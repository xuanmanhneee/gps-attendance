import { useTranslation } from '../../hooks/useTranslation';

interface BrandProps {
  isCollapsed?: boolean;
}

export const Brand = ({ isCollapsed = false }: BrandProps) => {
  const { t } = useTranslation();

  return (
    <div
      className={`flex items-center justify-center gap-[11px] pb-6 ${
        isCollapsed ? '' : 'md:justify-start md:px-2.5'
      }`}
    >
      <img src="/favicon.svg" alt="" className="size-9 shrink-0" />

      <span
        className={`font-display hidden text-lg font-extrabold tracking-[-0.04em] text-ink ${
          isCollapsed ? '' : 'md:inline'
        }`}
      >
        {t('app.brandPrimary')}{' '}
        <span className="text-accent-strong">{t('app.brandSecondary')}</span>
      </span>
    </div>
  );
};
