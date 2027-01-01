import type { DashboardSettings } from "../types";

const styles = {
    wrapper:
        "flex flex-col items-center text-center text-white select-none",

    time:
        "inline-flex items-baseline text-[clamp(4.5rem,10vw,8.5rem)] font-[350] leading-[0.88] tracking-[-0.065em] pe-[0.065em] tabular-nums",

    period:
        "ml-2 text-[clamp(1rem,1.8vw,1.5rem)] font-medium tracking-[-0.01em] text-white/85 sm:ml-3",

    date:
        "mt-5 text-sm font-medium tracking-[0.015em] text-white/90 sm:mt-6 sm:text-[17px]",
};

export function createClock(
    settings: DashboardSettings,
    signal: AbortSignal,
): HTMLElement {
    const clock = document.createElement("section");
    clock.className = styles.wrapper;
    clock.setAttribute("aria-live", "polite");

    const time = document.createElement("time");
    time.className = styles.time;

    const date = document.createElement("p");
    date.className = styles.date;

    clock.append(time, date);

    const render = () => {
        const now = new Date();

        if (settings.showClock) {
            time.hidden = false;
            time.dateTime = now.toISOString();

            const parts = new Intl.DateTimeFormat([], {
                hour: "numeric",
                minute: "2-digit",
                hour12: settings.clockFormat === "12h",
            }).formatToParts(now);

            const clockText = parts
                .filter((part) => part.type !== "dayPeriod")
                .map((part) => part.value)
                .join("").trim();

            const period =
                parts.find((part) => part.type === "dayPeriod")?.value ?? "";

            time.replaceChildren();

            const value = document.createTextNode(clockText);
            time.append(value);

            if (period) {
                const periodElement = document.createElement("span");
                periodElement.className = styles.period;
                periodElement.textContent = period;
                time.append(periodElement);
            }

            date.textContent = now.toLocaleDateString([], {
                weekday: "long",
                month: "long",
                day: "numeric",
            });
        } else {
            time.hidden = true;
        }

    };

    if (!settings.showClock) {
        render();
        return clock;
    }

    let timer: number | undefined;
    const refresh = () => {
        window.clearTimeout(timer);
        if (document.hidden || signal.aborted) return;
        render();
        timer = window.setTimeout(refresh, 60_000 - Date.now() % 60_000);
    };
    document.addEventListener("visibilitychange", refresh, { signal });
    signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
    refresh();

    return clock;
}
