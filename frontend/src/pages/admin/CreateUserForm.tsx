import React, { useId, useState } from "react";
import { ShieldCheck, User, UserCog } from "lucide-react";
import { PasswordInput } from "../../components/PasswordInput";
import { PasswordRequirements } from "../../components/PasswordRequirements";
import { PlayfulSelect } from "../../components/PlayfulSelect";
import {
  validatePassword,
  type PasswordPolicy,
} from "../../utils/passwordPolicy";
import { SettingsSectionHeader } from "../settings/SettingsRow";
import { useLocale } from "../../context/useLocale";

export type CreateUserInput = {
  email: string;
  name: string;
  username?: string;
  password?: string;
  oidcOnly: boolean;
  role: "ADMIN" | "USER";
  mustResetPassword: boolean;
  isActive: boolean;
};

type CreateUserFormProps = {
  oidcEnabled: boolean;
  passwordPolicy: PasswordPolicy;
  onSubmit: (input: CreateUserInput) => boolean | Promise<boolean>;
  onCancel: () => void;
};

export const CreateUserForm: React.FC<CreateUserFormProps> = ({
  oidcEnabled,
  passwordPolicy,
  onSubmit,
  onCancel,
}) => {
  const { t } = useLocale();
  const idPrefix = useId();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [oidcOnly, setOidcOnly] = useState(false);
  const [role, setRole] = useState<"ADMIN" | "USER">("USER");
  const [mustReset, setMustReset] = useState(true);
  const [active, setActive] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);
  const reset = () => {
    setEmail("");
    setName("");
    setUsername("");
    setPassword("");
    setOidcOnly(false);
    setRole("USER");
    setMustReset(true);
    setActive(true);
    setValidationError(null);
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const error = oidcOnly ? null : validatePassword(password, passwordPolicy);
    if (error) {
      setValidationError(error);
      return;
    }
    setValidationError(null);
    const created = await onSubmit({
      email: email.trim().toLowerCase(),
      name: name.trim(),
      username: username.trim() || undefined,
      password: oidcOnly ? undefined : password,
      oidcOnly,
      role,
      mustResetPassword: oidcOnly ? false : mustReset,
      isActive: active,
    });
    if (created) reset();
  };
  return (
    <section className="mb-8">
      <SettingsSectionHeader
        icon={<UserCog size={20} />}
        tileClassName="bg-cyan-400"
        title={t("admin.createUser.title")}
      />
      <form
        onSubmit={submit}
        className="ui-card grid grid-cols-1 items-start gap-4 p-4 sm:p-5 md:grid-cols-2"
      >
        {validationError && (
          <p className="ui-alert-error md:col-span-2">{validationError}</p>
        )}
        <div>
          <label
            htmlFor={`${idPrefix}-email`}
            className="ui-field-label mb-1 block"
          >
            {t("profile.email")}
          </label>
          <input
            id={`${idPrefix}-email`}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            className="ui-input w-full"
          />
        </div>
        <div>
          <label
            htmlFor={`${idPrefix}-name`}
            className="ui-field-label mb-1 block"
          >
            {t("auth.name")}
          </label>
          <input
            id={`${idPrefix}-name`}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            className="ui-input w-full"
          />
        </div>
        <div>
          <label
            htmlFor={`${idPrefix}-username`}
            className="ui-field-label mb-1 block"
          >
            {t("admin.createUser.username")}
          </label>
          <input
            id={`${idPrefix}-username`}
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            className="ui-input w-full"
          />
        </div>
        <div>
          <label
            id={`${idPrefix}-account-type-label`}
            htmlFor={`${idPrefix}-account-type`}
            className="ui-field-label mb-1 block"
          >
            {t("admin.createUser.accountType")}
          </label>
          <button
            id={`${idPrefix}-account-type`}
            aria-labelledby={`${idPrefix}-account-type-label ${idPrefix}-account-type`}
            type="button"
            onClick={() => {
              const next = !oidcOnly;
              setOidcOnly(next);
              if (next) setMustReset(false);
            }}
            disabled={!oidcEnabled}
            className={`ui-button-secondary w-full ${
              oidcOnly
                ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                : ""
            }`}
          >
            {oidcOnly
              ? t("admin.createUser.oidcInvite")
              : t("admin.createUser.localAccount")}
          </button>
          <p className="mt-1.5 text-xs font-medium text-slate-500 dark:text-neutral-400">
            {oidcOnly
              ? t("admin.createUser.oidcInviteHint")
              : t("admin.createUser.localAccountHint")}
          </p>
        </div>
        {!oidcOnly && (
          <div>
            <label
              htmlFor={`${idPrefix}-password`}
              className="ui-field-label mb-1 block"
            >
              {t("admin.createUser.tempPassword")}
            </label>
            <PasswordInput
              id={`${idPrefix}-password`}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={passwordPolicy.minLength}
              maxLength={passwordPolicy.maxLength}
              pattern={passwordPolicy.patternHtml}
              required
              className="ui-input w-full"
            />
            <PasswordRequirements
              password={password}
              policy={passwordPolicy}
              className="text-slate-600 dark:text-neutral-400"
            />
          </div>
        )}
        <div>
          <span className="ui-field-label mb-1 block">{t("admin.role")}</span>
          <PlayfulSelect
            ariaLabel={t("admin.role")}
            value={role}
            onChange={(value) => setRole(value as "ADMIN" | "USER")}
            options={[
              {
                value: "USER",
                label: t("admin.role.user"),
                icon: <User size={14} />,
              },
              {
                value: "ADMIN",
                label: t("admin.role.admin"),
                icon: <ShieldCheck size={14} />,
              },
            ]}
            className="w-full"
          />
        </div>
        <div>
          <label
            id={`${idPrefix}-reset-label`}
            htmlFor={`${idPrefix}-reset`}
            className="ui-field-label mb-1 block"
          >
            {t("admin.createUser.passwordReset")}
          </label>
          <button
            id={`${idPrefix}-reset`}
            aria-labelledby={`${idPrefix}-reset-label ${idPrefix}-reset`}
            type="button"
            onClick={() => !oidcOnly && setMustReset(!mustReset)}
            disabled={oidcOnly}
            className={`w-full ${
              mustReset ? "ui-button-warning" : "ui-button-secondary"
            }`}
          >
            {oidcOnly
              ? t("admin.createUser.notUsedForOidc")
              : mustReset
                ? t("admin.createUser.mustReset")
                : t("admin.createUser.noReset")}
          </button>
        </div>
        <div>
          <label
            id={`${idPrefix}-status-label`}
            htmlFor={`${idPrefix}-status`}
            className="ui-field-label mb-1 block"
          >
            {t("admin.createUser.accountStatus")}
          </label>
          <button
            id={`${idPrefix}-status`}
            aria-labelledby={`${idPrefix}-status-label ${idPrefix}-status`}
            type="button"
            onClick={() => setActive(!active)}
            className={`w-full ${
              active ? "ui-button-success" : "ui-button-secondary"
            }`}
          >
            {active ? t("admin.active") : t("admin.inactive")}
          </button>
        </div>
        <div className="md:col-span-2 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              reset();
              onCancel();
            }}
            className="ui-button-secondary px-4"
          >
            {t("common.cancel")}
          </button>
          <button type="submit" className="ui-button-primary px-4">
            {t("admin.createUser.create")}
          </button>
        </div>
      </form>
    </section>
  );
};
