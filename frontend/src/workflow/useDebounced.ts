import { useEffect, useState } from "react";

/**
 * Gives a value once it has stayed the same for a while (a search sent, or a count announced, after typing stops).
 * @param value - The value.
 * @param delay - Quiet time in milliseconds.
 * @returns The last value that stayed for the delay.
 */
export function useDebounced<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
