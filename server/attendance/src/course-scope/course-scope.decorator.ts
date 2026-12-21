import { SetMetadata } from '@nestjs/common';

export type CourseScopeTargetKind = 'section' | 'session' | 'record';

export interface CourseScopeTarget {
  kind: CourseScopeTargetKind;
  source: string;
  optional?: boolean;
}

export const COURSE_SCOPE_TARGET = 'courseScopeTarget';

export const CourseScopeTarget = (
  kind: CourseScopeTargetKind,
  source: string,
  optional = false,
) =>
  SetMetadata(COURSE_SCOPE_TARGET, {
    kind,
    source,
    optional,
  } satisfies CourseScopeTarget);
