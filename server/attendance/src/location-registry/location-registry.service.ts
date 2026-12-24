import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../common/database/prisma.service';
import { CreateBuildingRegistryDto } from './dto/create-building-registry.dto';
import { CreateRegistryRoomDto } from './dto/create-registry-room.dto';
import { UpdateRegistryRoomDto } from './dto/update-registry-room.dto';
import { UpdateBuildingRegistryDto } from './dto/update-building-registry.dto';

@Injectable()
export class LocationRegistryService {
  constructor(private readonly prisma: PrismaService) {}

  async listCampuses() {
    return this.prisma.campus.findMany({
      select: { id: true, code: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  async listBuildings(includeInactive = false) {
    const buildings = await this.prisma.building.findMany({
      where: includeInactive ? undefined : { status: 'ACTIVE' },
      include: {
        campus: { select: { code: true, name: true } },
        _count: { select: { rooms: true } },
      },
      orderBy: [{ campus: { name: 'asc' } }, { code: 'asc' }],
    });

    return buildings.map((building) => ({
      id: building.id,
      campus: building.campus,
      code: building.code,
      name: building.name,
      latitude: Number(building.latitude),
      longitude: Number(building.longitude),
      geofenceRadius:
        building.geofenceRadius === null
          ? null
          : Number(building.geofenceRadius),
      gpsAccuracyThreshold:
        building.gpsAccuracyThreshold === null
          ? null
          : Number(building.gpsAccuracyThreshold),
      lecturerValidationRadius:
        building.lecturerValidationRadius === null
          ? null
          : Number(building.lecturerValidationRadius),
      type: building.type,
      verified: building.verified,
      status: building.status,
      roomCount: building._count.rooms,
    }));
  }

  async createBuilding(dto: CreateBuildingRegistryDto, actorUserId: number) {
    const campus = await this.prisma.campus.findUnique({
      where: { id: dto.campusId },
      select: { id: true },
    });
    if (!campus) {
      throw new NotFoundException('Không tìm thấy khuôn viên trường');
    }

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const building = await transaction.building.create({
          data: {
            campusId: dto.campusId,
            code: dto.code.trim(),
            name: dto.name.trim(),
            latitude: dto.latitude,
            longitude: dto.longitude,
            type: 'BUILDING',
            verified: false,
          },
          include: {
            campus: { select: { code: true, name: true } },
          },
        });

        await transaction.auditLog.create({
          data: {
            actorUserId,
            action: 'LOCATION_REGISTRY_CREATED',
            entityType: 'Building',
            entityId: String(building.id),
            metadata: {
              before: null,
              after: {
                campusId: building.campusId,
                campus: building.campus,
                code: building.code,
                name: building.name,
                latitude: Number(building.latitude),
                longitude: Number(building.longitude),
                geofenceRadius: null,
                gpsAccuracyThreshold: null,
                verified: false,
                status: building.status,
              },
            },
          },
        });

        return {
          id: building.id,
          campus: building.campus,
          code: building.code,
          name: building.name,
          latitude: Number(building.latitude),
          longitude: Number(building.longitude),
          geofenceRadius: null,
          gpsAccuracyThreshold: null,
          lecturerValidationRadius: null,
          type: building.type,
          verified: building.verified,
          status: building.status,
          roomCount: 0,
        };
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Mã tòa nhà đã tồn tại trong Location Registry');
      }
      throw error;
    }
  }

  async updateBuilding(
    buildingId: number,
    dto: UpdateBuildingRegistryDto,
    actorUserId: number,
  ) {
    const building = await this.prisma.building.findUnique({
      where: { id: buildingId },
    });
    if (!building) {
      throw new NotFoundException('Không tìm thấy địa điểm trong registry');
    }

    const coordinatesChanged =
      (dto.latitude !== undefined && dto.latitude !== Number(building.latitude)) ||
      (dto.longitude !== undefined && dto.longitude !== Number(building.longitude));
    const radius = dto.geofenceRadius ?? building.geofenceRadius;
    const accuracyThreshold =
      dto.gpsAccuracyThreshold ?? building.gpsAccuracyThreshold;

    if (dto.verified === true && (radius === null || accuracyThreshold === null)) {
      throw new BadRequestException(
        'Cần cấu hình radius và GPS accuracy threshold trước khi xác minh địa điểm',
      );
    }

    const updated = await this.prisma.$transaction(async (transaction) => {
      const after = await transaction.building.update({
        where: { id: buildingId },
        data: {
          ...(dto.latitude !== undefined ? { latitude: dto.latitude } : {}),
          ...(dto.longitude !== undefined ? { longitude: dto.longitude } : {}),
          ...(dto.geofenceRadius !== undefined
            ? { geofenceRadius: dto.geofenceRadius }
            : {}),
          ...(dto.gpsAccuracyThreshold !== undefined
            ? { gpsAccuracyThreshold: dto.gpsAccuracyThreshold }
            : {}),
          ...(dto.lecturerValidationRadius !== undefined
            ? { lecturerValidationRadius: dto.lecturerValidationRadius }
            : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(coordinatesChanged
            ? { verified: false }
            : dto.verified !== undefined
              ? { verified: dto.verified }
              : {}),
        },
      });

      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'LOCATION_REGISTRY_UPDATED',
          entityType: 'Building',
          entityId: String(buildingId),
          metadata: {
            before: {
              latitude: Number(building.latitude),
              longitude: Number(building.longitude),
              geofenceRadius: building.geofenceRadius?.toNumber() ?? null,
              gpsAccuracyThreshold:
                building.gpsAccuracyThreshold?.toNumber() ?? null,
              verified: building.verified,
              status: building.status,
            },
            after: {
              latitude: Number(after.latitude),
              longitude: Number(after.longitude),
              geofenceRadius: after.geofenceRadius?.toNumber() ?? null,
              gpsAccuracyThreshold:
                after.gpsAccuracyThreshold?.toNumber() ?? null,
              verified: after.verified,
              status: after.status,
            },
          },
        },
      });

      return after;
    });

    return {
      id: updated.id,
      code: updated.code,
      name: updated.name,
      latitude: Number(updated.latitude),
      longitude: Number(updated.longitude),
      geofenceRadius:
        updated.geofenceRadius === null
          ? null
          : Number(updated.geofenceRadius),
      gpsAccuracyThreshold:
        updated.gpsAccuracyThreshold === null
          ? null
          : Number(updated.gpsAccuracyThreshold),
      lecturerValidationRadius:
        updated.lecturerValidationRadius === null
          ? null
          : Number(updated.lecturerValidationRadius),
      type: updated.type,
      verified: updated.verified,
      status: updated.status,
    };
  }

  async listRooms(includeInactive = false) {
    const rooms = await this.prisma.room.findMany({
      where: includeInactive ? undefined : { status: 'ACTIVE' },
      include: { registryBuilding: true },
      orderBy: [{ buildingId: 'asc' }, { floor: 'asc' }, { code: 'asc' }],
    });

    return rooms.map((room) => ({
      id: room.id,
      code: room.code,
      name: room.name,
      floor: room.floor,
      status: room.status,
      building: room.registryBuilding
        ? {
            id: room.registryBuilding.id,
            code: room.registryBuilding.code,
            name: room.registryBuilding.name,
            type: room.registryBuilding.type,
            verified: room.registryBuilding.verified,
          }
        : null,
    }));
  }

  async createRoom(dto: CreateRegistryRoomDto, actorUserId: number) {
    const buildingStatus = await this.assertAssignableBuilding(dto.buildingId);
    return this.prisma.$transaction(async (transaction) => {
      const room = await transaction.room.create({
        data: {
          code: dto.code.trim(),
          name: dto.name.trim(),
          buildingId: dto.buildingId,
          floor: dto.floor?.trim() || null,
          status: buildingStatus,
          building: null,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'ROOM_CREATED',
          entityType: 'Room',
          entityId: String(room.id),
          metadata: {
            code: room.code,
            buildingId: room.buildingId,
            floor: room.floor,
          },
        },
      });
      return room;
    });
  }

  async updateRoom(
    roomId: number,
    dto: UpdateRegistryRoomDto,
    actorUserId: number,
  ) {
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      include: { registryBuilding: { select: { status: true } } },
    });
    if (!room) {
      throw new NotFoundException('Không tìm thấy phòng học');
    }
    const buildingStatus =
      dto.buildingId !== undefined
        ? await this.assertAssignableBuilding(dto.buildingId)
        : room.registryBuilding?.status;
    const status =
      dto.status ??
      (buildingStatus === 'INACTIVE' ? 'INACTIVE' : room.status);
    if (buildingStatus === 'INACTIVE' && status === 'ACTIVE') {
      throw new BadRequestException(
        'Không thể kích hoạt phòng thuộc tòa nhà INACTIVE',
      );
    }

    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.room.update({
        where: { id: roomId },
        data: {
          ...(dto.buildingId !== undefined ? { buildingId: dto.buildingId } : {}),
          ...(dto.floor !== undefined
            ? { floor: dto.floor?.trim() || null }
            : {}),
          ...(dto.status !== undefined || buildingStatus === 'INACTIVE'
            ? { status }
            : {}),
        },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'ROOM_LOCATION_UPDATED',
          entityType: 'Room',
          entityId: String(roomId),
          metadata: {
            before: {
              buildingId: room.buildingId,
              floor: room.floor,
              status: room.status,
            },
            after: {
              buildingId: updated.buildingId,
              floor: updated.floor,
              status: updated.status,
            },
          },
        },
      });
      return updated;
    });
  }

  async deleteBuilding(buildingId: number, actorUserId: number) {
    const building = await this.prisma.building.findUnique({
      where: { id: buildingId },
      include: {
        _count: {
          select: {
            rooms: true,
            attendanceSessions: true,
          },
        },
      },
    });
    if (!building) {
      throw new NotFoundException('Không tìm thấy tòa nhà trong registry');
    }
    if (building._count.rooms > 0) {
      throw new ConflictException(
        `Không thể xóa tòa nhà đang có ${building._count.rooms} phòng học. Hãy chuyển hoặc xóa các phòng học trước.`,
      );
    }
    if (building._count.attendanceSessions > 0) {
      throw new ConflictException(
        `Không thể xóa tòa nhà đang được gắn với ${building._count.attendanceSessions} phiên điểm danh. Hãy tạm ngưng tòa nhà thay vì xóa.`,
      );
    }

    await this.prisma.$transaction(async (transaction) => {
      await transaction.building.delete({ where: { id: buildingId } });
      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'LOCATION_REGISTRY_DELETED',
          entityType: 'Building',
          entityId: String(buildingId),
          metadata: {
            before: {
              code: building.code,
              name: building.name,
              campusId: building.campusId,
              status: building.status,
            },
            after: null,
          },
        },
      });
    });

    return { id: buildingId, deleted: true as const };
  }

  async deleteRoom(roomId: number, actorUserId: number) {
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      include: {
        _count: {
          select: {
            sections: true,
            slots: true,
            attendanceSessions: true,
          },
        },
      },
    });
    if (!room) {
      throw new NotFoundException('Không tìm thấy phòng học');
    }

    const usageParts: string[] = [];
    if (room._count.sections > 0) {
      usageParts.push(`${room._count.sections} lớp học phần`);
    }
    if (room._count.slots > 0) {
      usageParts.push(`${room._count.slots} ca học`);
    }
    if (room._count.attendanceSessions > 0) {
      usageParts.push(`${room._count.attendanceSessions} phiên điểm danh`);
    }
    if (usageParts.length > 0) {
      throw new ConflictException(
        `Không thể xóa phòng học đang được sử dụng (${usageParts.join(', ')}). Hãy tạm ngưng phòng thay vì xóa.`,
      );
    }

    await this.prisma.$transaction(async (transaction) => {
      await transaction.room.delete({ where: { id: roomId } });
      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'ROOM_DELETED',
          entityType: 'Room',
          entityId: String(roomId),
          metadata: {
            before: {
              code: room.code,
              name: room.name,
              buildingId: room.buildingId,
              floor: room.floor,
              status: room.status,
            },
            after: null,
          },
        },
      });
    });

    return { id: roomId, deleted: true as const };
  }

  private async assertAssignableBuilding(buildingId: number) {
    const building = await this.prisma.building.findUnique({
      where: { id: buildingId },
      select: { type: true, status: true },
    });
    if (!building || building.type !== 'BUILDING') {
      throw new BadRequestException(
        'Phòng chỉ được liên kết với địa điểm loại BUILDING',
      );
    }
    return building.status;
  }
}
