// firebase/auth's package.json lists the browser "types" before the
// "react-native" condition, so TypeScript never sees the React Native entry.
// Metro does resolve it at runtime; this declares its one extra export.
import type { Persistence } from "firebase/auth";

declare module "firebase/auth" {
  export function getReactNativePersistence(storage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
  }): Persistence;
}
