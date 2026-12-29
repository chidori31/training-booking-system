import Link from "next/link";

import { loginAction } from "./actions";

type Props = { searchParams: Promise<{ error?: string | string[] }> };

export default async function LoginPage({ searchParams }: Props) {
  const { error } = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-card__back" href="/">
          ← На главную
        </Link>

        <div className="auth-card__header">
          <p className="auth-card__eyebrow">Личный кабинет</p>
          <h1>Вход</h1>
          <p>Введите логин и пароль, указанные при регистрации.</p>
        </div>

        <form action={loginAction} className="auth-form">
          <label className="form-field">
            <span>Логин</span>

            <input
              autoCapitalize="none"
              autoComplete="username"
              maxLength={50}
              name="login"
              placeholder="Введите логин"
              required
              type="text"
            />
          </label>

          <label className="form-field">
            <span>Пароль</span>

            <input
              autoComplete="current-password"
              maxLength={72}
              name="password"
              placeholder="Введите пароль"
              required
              type="password"
            />
          </label>

          {error && (
            <p className="form-message form-message--error" role="alert">
              {error === "unavailable"
                ? "Сервис временно недоступен. Попробуйте ещё раз."
                : "Не удалось войти. Проверьте логин и пароль."}
            </p>
          )}

          <button className="button button--primary auth-form__submit" type="submit">
            Войти
          </button>
        </form>

        <p className="auth-card__footer">
          Нет аккаунта?{" "}
          <Link href="/register">
            Зарегистрироваться
          </Link>
        </p>

        <div className="auth-notice">
          Восстановление пароля выполняется через тренера.
        </div>
      </section>
    </main>
  );
}
