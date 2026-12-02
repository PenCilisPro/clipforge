import { Stack } from "expo-router";
import { colors } from "@/lib/theme";

/** Per-tab stack with an iOS large title that collapses on scroll. */
export function TabStack({ title }: { title: string }) {
  return (
    <Stack
      screenOptions={{
        headerLargeTitleEnabled: true,
        headerTransparent: true,
        headerBlurEffect: "systemChromeMaterialDark",
        headerLargeStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.text,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="index" options={{ title }} />
    </Stack>
  );
}
