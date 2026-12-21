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
      <img
        src="/dlu-system-logo.png"
        alt="Logo Trường Đại học Đà Lạt"
        className="h-[34px] w-[34px] shrink-0 rounded-full bg-white object-cover"
      />

      <span
        className={`font-display hidden text-[16px] font-extrabold tracking-[-0.04em] text-green-100 ${
          isCollapsed ? '' : 'md:inline'
        }`}
      >
        {t('app.brandPrimary')}{' '}
        <span className="text-green-200">{t('app.brandSecondary')}</span>
      </span>
    </div>
  );
};
