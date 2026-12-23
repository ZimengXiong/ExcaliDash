import React, { useId, useState } from "react";
import { ShieldCheck, User, UserCog } from "lucide-react";
import { PasswordRequirements } from "../../components/PasswordRequirements";
import { PlayfulSelect } from "../../components/PlayfulSelect";
import {
  validatePassword,
  type PasswordPolicy,
} from "../../utils/passwordPolicy";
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
    <div className="mb-6 bg-white dark:bg-neutral-900 border-2 border-black dark:border-neutral-700 rounded-2xl shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] dark:shadow-[4px_4px_0px_0px_rgba(255,255,255,0.2)] p-4 sm:p-6">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-12 h-12 bg-indigo-50 dark:bg-neutral-800 rounded-xl flex items-center justify-center border-2 border-indigo-100 dark:border-neutral-700">
          <UserCog size={24} className="text-indigo-600 dark:text-indigo-400" />
        </div>
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
          {t("admin.createUser.title")}
        </h2>
      </div>
      <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {validationError && (
          <p className="md:col-span-2 text-sm font-medium text-red-600">
            {validationError}
          </p>
        )}
        <div>
          <label
            htmlFor={`${idPrefix}-email`}
            className="block text-sm font-bold text-slate-700 dark:text-neutral-300 mb-2"
          >
            {t("profile.email")}
          </label>
          <input
            id={`${idPrefix}-email`}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border-2 border-slate-200 dark:border-neutral-700 rounded-xl text-slate-900 dark:text-white outline-none"
          />
        </div>
        <div>
          <label
            htmlFor={`${idPrefix}-name`}
            className="block text-sm font-bold text-slate-700 dark:text-neutral-300 mb-2"
          >
            {t("auth.name")}
          </label>
          <input
            id={`${idPrefix}-name`}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border-2 border-slate-200 dark:border-neutral-700 rounded-xl text-slate-900 dark:text-white outline-none"
          />
        </div>
        <div>
          <label
            htmlFor={`${idPrefix}-username`}
            className="block text-sm font-bold text-slate-700 dark:text-neutral-300 mb-2"
          >
            {t("admin.createUser.username")}
          </label>
          <input
            id={`${idPrefix}-username`}
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border-2 border-slate-200 dark:border-neutral-700 rounded-xl text-slate-900 dark:text-white outline-none"
          />
        </div>
        <div>
          <label
            id={`${idPrefix}-account-type-label`}
            htmlFor={`${idPrefix}-account-type`}
            className="block text-sm font-bold text-slate-700 dark:text-neutral-300 mb-2"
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
            className={`w-full px-4 py-3 rounded-xl border-2 font-bold transition-all text-sm ${
              oidcOnly
                ? "border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950 text-blue-800 dark:text-blue-200"
                : "border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-600 dark:text-neutral-300"
            } ${!oidcEnabled ? "opacity-60 cursor-not-allowed" : ""}`}
          >
            {oidcOnly
              ? t("admin.createUser.oidcInvite")
              : t("admin.createUser.localAccount")}
          </button>
          <p className="mt-2 text-xs text-slate-500 dark:text-neutral-400">
            {oidcOnly
              ? t("admin.createUser.oidcInviteHint")
              : t("admin.createUser.localAccountHint")}
          </p>
        </div>
        {!oidcOnly && (
          <div>
            <label
              htmlFor={`${idPrefix}-password`}
              className="block text-sm font-bold text-slate-700 dark:text-neutral-300 mb-2"
            >
              {t("admin.createUser.tempPassword")}
            </label>
            <input
              id={`${idPrefix}-password`}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={passwordPolicy.minLength}
              maxLength={passwordPolicy.maxLength}
              pattern={passwordPolicy.patternHtml}
              required
              className="w-full px-4 py-3 bg-white dark:bg-neutral-800 border-2 border-slate-200 dark:border-neutral-700 rounded-xl text-slate-900 dark:text-white outline-none"
            />
            <PasswordRequirements
              password={password}
              policy={passwordPolicy}
              className="text-slate-600 dark:text-neutral-400"
            />
          </div>
        )}
        <div>
          <span className="block text-sm font-bold text-slate-700 dark:text-neutral-300 mb-2">
            {t("admin.role")}
          </span>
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
            buttonClassName="w-full px-4 py-3 font-normal"
          />
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-4 pt-4">
          <div className="flex-1 w-full">
            <label
              id={`${idPrefix}-reset-label`}
              htmlFor={`${idPrefix}-reset`}
              className="block text-sm font-bold text-slate-700 dark:text-neutral-300 mb-2"
            >
              {t("admin.createUser.passwordReset")}
            </label>
            <button
              id={`${idPrefix}-reset`}
              aria-labelledby={`${idPrefix}-reset-label ${idPrefix}-reset`}
              type="button"
              onClick={() => !oidcOnly && setMustReset(!mustReset)}
              disabled={oidcOnly}
              className={`w-full px-4 py-3 rounded-xl border-2 font-bold transition-all text-sm ${
                mustReset
                  ? "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-200"
                  : "border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-600 dark:text-neutral-300"
              } ${oidcOnly ? "opacity-60 cursor-not-allowed" : ""}`}
            >
              {oidcOnly
                ? t("admin.createUser.notUsedForOidc")
                : mustReset
                  ? t("admin.createUser.mustReset")
                  : t("admin.createUser.noReset")}
            </button>
          </div>
          <div className="flex-1 w-full">
            <label
              id={`${idPrefix}-status-label`}
              htmlFor={`${idPrefix}-status`}
              className="block text-sm font-bold text-slate-700 dark:text-neutral-300 mb-2"
            >
              {t("admin.createUser.accountStatus")}
            </label>
            <button
              id={`${idPrefix}-status`}
              aria-labelledby={`${idPrefix}-status-label ${idPrefix}-status`}
              type="button"
              onClick={() => setActive(!active)}
              className={`w-full px-4 py-3 rounded-xl border-2 font-bold transition-all text-sm ${
                active
                  ? "border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                  : "border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-600 dark:text-neutral-300"
              }`}
            >
              {active ? t("admin.active") : t("admin.inactive")}
            </button>
          </div>
        </div>
        <div className="md:col-span-2 flex items-center justify-end gap-3 pt-2">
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
    </div>
  );
};
