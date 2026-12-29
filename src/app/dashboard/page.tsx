import Link from "next/link";
import { redirect } from "next/navigation";

import { logoutAction } from "@/app/login/actions";
import { getCurrentUser } from "@/lib/auth";
import { upcomingWorkouts, type Outcome, type ScheduleItem } from "@/lib/booking";
import { prisma } from "@/lib/prisma";

import { updateBooking } from "./actions";
import { Submit } from "./submit";

export const dynamic = "force-dynamic";
export const metadata = { title: "Расписание · Training" };

const date = new Intl.DateTimeFormat("ru-RU", {
  weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Moscow",
});
const clock = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow",
});

const notices: Record<Outcome, string> = {
  reserved: "Место за вами. Подтвердите участие до начала занятия.",
  confirmed: "Участие подтверждено.",
  waiting: "Вы в очереди. Если место освободится, запись появится автоматически.",
  cancelled: "Запись отменена.",
  left: "Вы вышли из очереди.",
  changed: "Запись уже изменилась. Проверьте её текущий статус в расписании.",
  closed: "Запись закрыта. Выберите другое занятие.",
  unavailable: "Не удалось обновить запись. Обновите расписание и проверьте статус.",
};

function WorkoutRow({ item, mine }: { item: ScheduleItem; mine: boolean }) {
  const { status, capacity, occupied, title, startsAt } = item;
  const full = occupied >= capacity;
  const waiting = status === "WAITLISTED";
  const detail = `${title}, ${date.format(startsAt)}, ${clock.format(startsAt)}`;
  const label = waiting ? `В очереди · ${item.position} из ${item.waiting}`
    : status === "CONFIRMED" ? "Участие подтверждено"
    : status === "RESERVED" ? "Место за вами"
    : full ? "Группа заполнена" : `Свободно ${capacity - occupied} из ${capacity}`;

  return (
    <li className="workout">
      <time dateTime={startsAt.toISOString()}>
        <span>{date.format(startsAt)}</span>
        <strong>{clock.format(startsAt)}</strong>
      </time>
      <div className="workout__name">
        <h3>{title}</h3>
        <p>{item.durationMinutes} мин · {capacity} {seats(capacity)}</p>
      </div>
      <div className="workout__status">
        <span className={`tag ${waiting || (!status && full) ? "tag--queue" : ""}`}>
          {label}
        </span>
        {!waiting && item.waiting > 0 && <p>В очереди {item.waiting}</p>}
      </div>
      <form className="workout__actions" action={updateBooking}>
        <input type="hidden" name="workoutId" value={item.id} />
        {mine && <input type="hidden" name="view" value="mine" />}
        {item.bookingId && <input type="hidden" name="bookingId" value={item.bookingId} />}
        {!status && (
          <Submit action="join" detail={detail}>{full ? "Встать в очередь" : "Записаться"}</Submit>
        )}
        {status === "RESERVED" && (
          <Submit action="confirm" detail={detail}>Подтвердить</Submit>
        )}
        {status === "CONFIRMED" && (
          <a
            href={`/dashboard/calendar?workout=${encodeURIComponent(item.id)}`}
            className="button button--primary"
            download
            aria-label={`В календарь · ${detail} · скачать файл .ics`}
          >
            В календарь
          </a>
        )}
        {status && (
          <Submit action={waiting ? "leave" : "cancel"} detail={detail} secondary>
            {waiting ? "Выйти из очереди" : "Отменить запись"}
          </Submit>
        )}
      </form>
    </li>
  );
}

function seats(count: number) {
  const index = new Intl.PluralRules("ru-RU").select(count);
  return index === "one" ? "место" : index === "few" ? "места" : "мест";
}

type Props = { searchParams: Promise<{ view?: string; notice?: string }> };

export default async function DashboardPage({ searchParams }: Props) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { view, notice } = await searchParams;
  const message = typeof notice === "string" && Object.hasOwn(notices, notice)
    ? notices[notice as Outcome] : null;
  const mine = view === "mine";
  const all = await upcomingWorkouts(prisma, user.id);
  const own = all.filter((item) => item.status !== null);
  const next = own.find((item) => item.status !== "WAITLISTED");
  const items = mine ? own : all;

  return (
    <main className="dashboard-page">
      <header className="dashboard-header">
        <Link className="brand" href="/">Training</Link>
        <div className="account">
          <details>
            <summary>{user.fullName}</summary>
            <dl className="profile-list">
              <div><dt>Логин</dt><dd>{user.login}</dd></div>
              <div><dt>Телефон</dt><dd>{user.phone}</dd></div>
              <div><dt>Возраст</dt><dd>{user.age}</dd></div>
              <div><dt>Роль</dt><dd>{user.role === "ADMIN" ? "Администратор" : "Клиент"}</dd></div>
              <div><dt>ВКонтакте</dt><dd>{user.vkUserId ? "Подключён" : "Не подключён"}</dd></div>
            </dl>
          </details>
          <form action={logoutAction}>
            <button type="submit" className="text-button">Выйти</button>
          </form>
        </div>
      </header>

      <section className="next-card" aria-labelledby="next-title">
        <div>
          <p className="eyebrow">{next ? "Ближайшая тренировка" : "Личный кабинет"}</p>
          <h1 id="next-title">{next?.title ?? "Выберите тренировку"}</h1>
          <p>{next
            ? `${date.format(next.startsAt)} · ${clock.format(next.startsAt)} мск · ${next.durationMinutes} мин`
            : "Запишитесь на свободное место или встаньте в очередь."}</p>
        </div>
        {next && <span className="next-card__state">
          {next.status === "CONFIRMED" ? "Участие подтверждено" : "Ожидает подтверждения"}
        </span>}
      </section>

      <section id="schedule" aria-labelledby="title">
        <div className="schedule-heading">
          <div>
            <h2 id="title">Расписание</h2>
            <form className="refresh" method="get" action="/dashboard">
              {mine && <input type="hidden" name="view" value="mine" />}
              Время московское · <button type="submit">Обновить</button>
            </form>
          </div>
          <nav className="tabs" aria-label="Фильтр расписания">
            <Link href="/dashboard#schedule" aria-current={!mine ? "page" : undefined}>Все занятия</Link>
            <Link href="/dashboard?view=mine#schedule" aria-current={mine ? "page" : undefined}>
              Мои записи · {own.length}
            </Link>
          </nav>
        </div>

        {message && <p role="status" className="notice">{message}</p>}
        {items.length > 0 ? (
          <ul className="schedule">
            {items.map((item) => <WorkoutRow key={item.id} item={item} mine={mine} />)}
          </ul>
        ) : (
          <div className="empty">
            <h3>{mine ? "Вы пока никуда не записаны" : "Новых занятий пока нет"}</h3>
            {mine ? <Link href="/dashboard#schedule">Показать все занятия</Link>
              : <p>Здесь появятся тренировки, когда тренер добавит их в расписание.</p>}
          </div>
        )}
        <details className="rules">
          <summary>Как работают запись и очередь</summary>
          <p>Если мест уже нет, вы попадёте в очередь. Освободившееся место получит первый участник. Обновите расписание, чтобы увидеть свой статус.</p>
          <p>Подтвердите участие до начала занятия. Если планы поменялись, отмените запись. Пока тренировка не началась, ваше место сохраняется и без подтверждения.</p>
          <p>После подтверждения нажмите «В календарь», чтобы скачать файл .ics. Если отмените запись, удалите событие из календаря вручную.</p>
        </details>
      </section>
    </main>
  );
}
