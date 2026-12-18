import { useTranslation } from '../../hooks/useTranslation';

interface BrandProps {
  isCollapsed?: boolean;
}

export const Brand = ({ isCollapsed = false }: BrandProps) => {
  const { t } = useTranslation();

  return (
    <div className="flex items-center gap-2.5">
      <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface shadow-xs ring-1 ring-line">
        <img src="/favicon.svg" alt="" className="size-5 shrink-0" />
      </div>

      <span
        className={`hidden text-[15px] font-semibold tracking-[-0.02em] text-ink ${
          isCollapsed ? '' : 'md:inline'
        }`}
      >
        {t('app.brandPrimary')}{' '}
        <span className="font-normal text-muted">
          {t('app.brandSecondary')}
        </span>
      </span>
    </div>
  );
};
