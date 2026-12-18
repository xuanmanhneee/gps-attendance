import type { ReactNode } from 'react';

type PageHeadingProps = {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
};

export const PageHeading = ({
  eyebrow,
  title,
  description,
  action,
}: PageHeadingProps) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div>
      {eyebrow && (
        <p className="mb-1 text-[12px] font-medium text-muted-soft">
          {eyebrow}
        </p>
      )}

      <h1 className="font-display text-[22px] font-semibold tracking-[-0.025em] text-ink md:text-[24px]">
        {title}
      </h1>

      {description && (
        <p className="mt-1 text-[13.5px] text-muted">{description}</p>
      )}
    </div>

    {action}
  </div>
);
