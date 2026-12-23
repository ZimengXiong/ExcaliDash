import {
  Archive,
  CopyPlus,
  PanelLeft,
  Eye,
  EyeOff,
  Languages,
  Monitor,
  Moon,
  Sun,
  Zap,
  ZapOff,
} from "lucide-react";
import type * as api from "../../api";
import { PlayfulSelect } from "../../components/PlayfulSelect";
import { PlayfulSwitch } from "../../components/PlayfulSwitch";
import { UpdateSettingsCard } from "./UpdateSettingsCard";
import { DefaultElementStyleCard } from "./DefaultElementStyleCard";
import type { DefaultElementStyle } from "../../utils/defaultElementStyle";
import {
  SettingsCard,
  SettingsRow,
  settingsPrimaryButtonClass,
} from "./SettingsRow";
import { useLocale } from "../../context/useLocale";
import { localeForLanguageCode, LOCALES, SUPPORTED_LOCALES } from "../../i18n";
import {
  MIN_IMAGE_COMPRESSION_THRESHOLD_MB,
  MAX_IMAGE_COMPRESSION_THRESHOLD_MB,
  normalizeImageCompressionThreshold,
} from "../../utils/imageCompressionSettings";

type SettingsMainGridProps = {
  exportBackup: () => void;
  theme: "light" | "dark";
  themePreference: api.ThemePreference;
  onThemePreferenceChange: (preference: api.ThemePreference) => void;
  imageCompression: boolean;
  toggleImageCompression: () => void;
  imageCompressionThresholdMb: number;
  onImageCompressionThresholdChange: (value: number) => void;
  editorAutoHide: boolean;
  onEditorAutoHideChange: (enabled: boolean) => void;
  compactSidebar: boolean;
  onCompactSidebarChange: (enabled: boolean) => void;
  appendDroppedDrawings: boolean;
  onAppendDroppedDrawingsChange: (enabled: boolean) => void;
  defaultElementStyle: DefaultElementStyle | null;
  onDefaultElementStyleChange: (style: DefaultElementStyle | null) => void;
  updateChannel: api.UpdateChannel;
  updateInfo: api.UpdateInfo | null;
  updateLoading: boolean;
  updateError: string | null;
  onUpdateChannelChange: (channel: api.UpdateChannel) => void;
  onCheckForUpdates: () => void;
};

export const SettingsMainGrid = ({
  exportBackup,
  theme,
  themePreference,
  onThemePreferenceChange,
  imageCompression,
  toggleImageCompression,
  imageCompressionThresholdMb,
  onImageCompressionThresholdChange,
  editorAutoHide,
  onEditorAutoHideChange,
  compactSidebar,
  onCompactSidebarChange,
  appendDroppedDrawings,
  onAppendDroppedDrawingsChange,
  defaultElementStyle,
  onDefaultElementStyleChange,
  updateChannel,
  updateInfo,
  updateLoading,
  updateError,
  onUpdateChannelChange,
  onCheckForUpdates,
}: SettingsMainGridProps) => {
  const { language, setLanguage, t } = useLocale();
  const selectedLocale = localeForLanguageCode(language);

  return (
    <SettingsCard>
      <SettingsRow
        icon={<Languages size={20} />}
        tileClassName="border-black bg-emerald-400 text-black dark:border-neutral-700 dark:bg-emerald-400 dark:text-black"
        title={t("settings.language")}
      >
        <PlayfulSelect
          ariaLabel={t("settings.language")}
          value={
            selectedLocale ? LOCALES[selectedLocale].languageCode : language
          }
          onChange={setLanguage}
          align="right"
          portal
          options={[
            ...SUPPORTED_LOCALES.map((locale) => ({
              value: LOCALES[locale].languageCode,
              label: LOCALES[locale].label,
            })),
            ...(!selectedLocale
              ? [
                  {
                    value: language,
                    label: t("settings.editorLanguage", { language }),
                  },
                ]
              : []),
          ]}
          buttonClassName="h-10 min-w-[150px] px-3"
          menuClassName="min-w-[170px]"
        />
      </SettingsRow>

      <SettingsRow
        icon={theme === "light" ? <Sun size={20} /> : <Moon size={20} />}
        tileClassName="border-black bg-amber-400 text-black dark:border-neutral-700 dark:bg-amber-400 dark:text-black"
        title={t("settings.appearance")}
        description={
          themePreference === "system"
            ? t(
                theme === "dark"
                  ? "settings.followingSystemDark"
                  : "settings.followingSystemLight",
              )
            : undefined
        }
      >
        <PlayfulSelect
          ariaLabel={t("settings.theme")}
          value={themePreference}
          onChange={(value) =>
            onThemePreferenceChange(
              value === "light" || value === "dark" ? value : "system",
            )
          }
          options={[
            {
              value: "light",
              label: t("settings.theme.light"),
              icon: <Sun size={14} />,
            },
            {
              value: "dark",
              label: t("settings.theme.dark"),
              icon: <Moon size={14} />,
            },
            {
              value: "system",
              label: t("settings.theme.system"),
              icon: <Monitor size={14} />,
            },
          ]}
        />
      </SettingsRow>

      <SettingsRow
        icon={editorAutoHide ? <EyeOff size={20} /> : <Eye size={20} />}
        tileClassName="border-black bg-cyan-400 text-black dark:border-neutral-700 dark:bg-cyan-400 dark:text-black"
        title={t("settings.autoHideHeader")}
        description={
          editorAutoHide
            ? t("settings.hideByDefault")
            : t("settings.keepVisibleByDefault")
        }
      >
        <PlayfulSwitch
          checked={editorAutoHide}
          onChange={onEditorAutoHideChange}
          ariaLabel={t("settings.toggleAutoHideHeader")}
        />
      </SettingsRow>

      <SettingsRow
        icon={<PanelLeft size={20} />}
        tileClassName="border-black bg-violet-400 text-black dark:border-neutral-700 dark:bg-violet-400 dark:text-black"
        title={t("settings.compactSidebar")}
        description={t("settings.compactSidebarDescription")}
      >
        <PlayfulSwitch
          checked={compactSidebar}
          onChange={onCompactSidebarChange}
          ariaLabel={t("settings.toggleCompactSidebar")}
        />
      </SettingsRow>

      <SettingsRow
        icon={<CopyPlus size={20} />}
        tileClassName="border-black bg-rose-400 text-black dark:border-neutral-700 dark:bg-rose-400 dark:text-black"
        title={t("settings.appendDropped")}
        description={t("settings.appendDroppedDescription")}
      >
        <PlayfulSwitch
          checked={appendDroppedDrawings}
          onChange={onAppendDroppedDrawingsChange}
          ariaLabel={t("settings.toggleAppendDropped")}
        />
      </SettingsRow>

      <DefaultElementStyleCard
        style={defaultElementStyle}
        onChange={onDefaultElementStyleChange}
      />

      <SettingsRow
        icon={imageCompression ? <Zap size={20} /> : <ZapOff size={20} />}
        tileClassName="border-black bg-blue-400 text-black dark:border-neutral-700 dark:bg-blue-400 dark:text-black"
        title={t("settings.optimizedImages")}
        description={
          imageCompression
            ? t("settings.compressImagesOver", {
                size: imageCompressionThresholdMb,
              })
            : t("settings.originalQuality")
        }
      >
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-neutral-300">
            <input
              aria-label={t("settings.compressionThreshold")}
              type="number"
              min={MIN_IMAGE_COMPRESSION_THRESHOLD_MB}
              max={MAX_IMAGE_COMPRESSION_THRESHOLD_MB}
              step="0.05"
              key={imageCompressionThresholdMb}
              defaultValue={imageCompressionThresholdMb}
              disabled={!imageCompression}
              onBlur={(event) => {
                const input = event.currentTarget;
                const value = Number.isFinite(input.valueAsNumber)
                  ? normalizeImageCompressionThreshold(input.valueAsNumber)
                  : imageCompressionThresholdMb;
                input.value = String(value);
                if (value !== imageCompressionThresholdMb) {
                  onImageCompressionThresholdChange(value);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              className="ui-input w-24 text-sm tabular-nums disabled:opacity-50"
            />
            <span>{t("settings.megabytes")}</span>
          </label>
          <PlayfulSwitch
            checked={imageCompression}
            onChange={() => toggleImageCompression()}
            ariaLabel={t("settings.toggleImageOptimization")}
          />
        </div>
      </SettingsRow>

      <SettingsRow
        icon={<Archive size={20} />}
        tileClassName="border-black bg-indigo-400 text-black dark:border-neutral-700 dark:bg-indigo-400 dark:text-black"
        title={t("settings.exportBackup")}
      >
        <button onClick={exportBackup} className={settingsPrimaryButtonClass}>
          {t("drawing.menu.export")}
        </button>
      </SettingsRow>

      <UpdateSettingsCard
        updateChannel={updateChannel}
        updateInfo={updateInfo}
        updateLoading={updateLoading}
        updateError={updateError}
        onChannelChange={onUpdateChannelChange}
        onCheckForUpdates={onCheckForUpdates}
      />
    </SettingsCard>
  );
};
