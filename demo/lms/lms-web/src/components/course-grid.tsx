import { FiArrowUpRight, FiBookOpen, FiMapPin, FiUsers } from 'react-icons/fi';
import { Link } from 'react-router-dom';
import type { Course } from '../types';
import { Badge } from './ui/badge';

const ACCENTS = [
  'from-brand-500 to-brand-700',
  'from-blue-light-500 to-brand-600',
  'from-success-600 to-blue-light-600',
];

export function CourseGrid({ courses }: { courses: Course[] }) {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
      {courses.map((course, index) => (
        <Link
          key={course.id}
          to={`/courses/${course.id}`}
          className="group flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-theme-md dark:border-gray-800 dark:bg-white/[0.03] dark:hover:border-brand-500/40"
        >
          <div
            className={`relative flex flex-col justify-between bg-gradient-to-br ${ACCENTS[index % ACCENTS.length]} px-5 py-4 text-white`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-medium uppercase tracking-wider text-white/80">
                {course.termName ?? 'Học kỳ hiện hành'}
              </span>
              {course.credits ? (
                <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
                  {course.credits} TC
                </span>
              ) : null}
            </div>
            <div className="mt-4 flex items-end justify-between gap-2">
              <b className="text-xl font-bold tracking-tight">{course.code}</b>
              <FiBookOpen className="h-5 w-5 text-white/70" aria-hidden="true" />
            </div>
          </div>

          <div className="flex flex-1 flex-col p-5">
            <h3 className="line-clamp-2 min-h-[44px] text-base font-semibold text-gray-800 group-hover:text-brand-600 dark:text-white/90 dark:group-hover:text-brand-400 transition-colors">
              {course.name}
            </h3>

            <div className="mt-3 space-y-1.5 text-sm text-gray-500 dark:text-gray-400">
              <p className="flex items-center gap-2">
                <FiUsers className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                <span>
                  GV <strong className="font-medium text-gray-700 dark:text-gray-300">{course.lecturerCode}</strong>
                  {course.studentCount !== undefined
                    ? ` · ${course.studentCount}/${course.capacity ?? 60} SV`
                    : ''}
                </span>
              </p>
              {course.roomName && (
                <p className="flex items-center gap-2">
                  <FiMapPin className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                  <span className="truncate">
                    {course.roomName}
                    {course.buildingName ? ` (${course.buildingName})` : ''}
                  </span>
                </p>
              )}
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-gray-100 pt-4 dark:border-gray-800">
              <Badge color="primary">
                {course.totalPeriods ? `${course.totalPeriods} tiết` : 'Lớp học phần'}
              </Badge>
              <span className="inline-flex items-center gap-1 text-sm font-medium text-brand-500 group-hover:text-brand-600 dark:text-brand-400">
                Quản lý
                <FiArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}
