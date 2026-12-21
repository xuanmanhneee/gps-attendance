import { ApiProperty } from '@nestjs/swagger';
import { ArrayUnique, IsArray, IsInt, Min } from 'class-validator';

export class UpdateCourseSectionLecturersDto {
  @ApiProperty({
    description:
      'Danh sách User.id của các organizer được phân công; mảng rỗng sẽ gỡ toàn bộ phân công.',
    example: [12, 18],
    type: [Number],
  })
  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  lecturerIds!: number[];
}
