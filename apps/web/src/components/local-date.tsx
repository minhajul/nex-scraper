"use client";
import { useSyncExternalStore } from "react";

const noSubscription = () => () => {};

const format = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * A date in the browser's own locale and time zone. The server renders the page in its own, so
 * the text waits for hydration rather than mismatch it.
 */
export function LocalDate({ value }: { value: string }) {
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  return <time dateTime={value}>{hydrated ? format(value) : ""}</time>;
}
