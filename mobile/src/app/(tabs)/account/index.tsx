import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import type { SFSymbol } from "expo-symbols";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/ui";
import { api } from "@/lib/api";
import { signOut, useAuth } from "@/lib/auth";
import { config } from "@/lib/config";
import { colors, radius } from "@/lib/theme";
import type { Profile } from "@/lib/types";
import { useApi } from "@/lib/useApi";

const PLAN_LABEL = { free: "Free", pro: "Pro", business: "Business" } as const;

export default function Account() {
  const { user } = useAuth();
  const { data } = useApi<{ profile: Profile }>("/api/me");
  const profile = data?.profile;
  const [deleting, setDeleting] = useState(false);

  const name = profile?.display_name || user?.displayName || user?.email?.split("@")[0] || "You";

  function confirmDelete() {
    Alert.alert(
      "Delete your account?",
      "This permanently deletes every project, clip and connected account. It can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete account",
          style: "destructive",
          onPress: async () => {
            setDeleting(true);
            try {
              await api("/api/me", { method: "DELETE", body: { confirm: "DELETE" } });
              await signOut();
            } catch (e) {
              Alert.alert("Couldn't delete your account", e instanceof Error ? e.message : "Try again.");
            } finally {
              setDeleting(false);
            }
          },
        },
      ]
    );
  }

  const openWeb = (path: string) =>
    config.webUrl && WebBrowser.openBrowserAsync(`${config.webUrl}${path}`);

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={s.scroll}>
      <View style={s.header}>
        <View style={s.avatar}>
          <Text style={s.avatarText}>{name[0]?.toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.name} numberOfLines={1}>{name}</Text>
          <Text style={s.email} numberOfLines={1}>{user?.email ?? "Signed in with Apple"}</Text>
        </View>
      </View>

      <View style={s.stats}>
        <Stat label="Plan" value={profile ? PLAN_LABEL[profile.plan] : "–"} />
        <View style={s.divider} />
        <Stat label="Credits left" value={profile ? String(profile.credits_remaining) : "–"} />
      </View>

      <Group>
        <Row icon="doc.text" label="Terms of Service" onPress={() => openWeb("/terms")} />
        <Row icon="hand.raised" label="Privacy Policy" onPress={() => openWeb("/privacy")} />
      </Group>

      <Group>
        <Row icon="rectangle.portrait.and.arrow.right" label="Sign out" onPress={() => signOut()} />
        <Row
          icon="trash"
          label={deleting ? "Deleting…" : "Delete account"}
          destructive
          onPress={deleting ? undefined : confirmDelete}
        />
      </Group>

      <Text style={s.version}>ClipForge {Constants.expoConfig?.version}</Text>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, alignItems: "center", gap: 2 }}>
      <Text style={s.statValue}>{value}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

function Group({ children }: { children: React.ReactNode }) {
  return <View style={s.group}>{children}</View>;
}

function Row({
  icon,
  label,
  onPress,
  destructive,
}: {
  icon: SFSymbol;
  label: string;
  onPress?: () => void;
  destructive?: boolean;
}) {
  const color = destructive ? colors.danger : colors.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceHigh }]}
    >
      <Icon name={icon} size={18} color={color} />
      <Text style={[s.rowLabel, { color }]}>{label}</Text>
      {!destructive && <Icon name="chevron.right" size={13} color={colors.faint} />}
    </Pressable>
  );
}

const s = StyleSheet.create({
  scroll: { padding: 16, gap: 20, paddingBottom: 48 },
  header: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 4 },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: "#fff", fontSize: 24, fontWeight: "700" },
  name: { color: colors.text, fontSize: 20, fontWeight: "700" },
  email: { color: colors.muted, fontSize: 14, marginTop: 2 },
  stats: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: 16,
  },
  divider: { width: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  statValue: { color: colors.text, fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
  statLabel: { color: colors.muted, fontSize: 13 },
  group: { backgroundColor: colors.surface, borderRadius: radius.lg, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, height: 52 },
  rowLabel: { flex: 1, fontSize: 16 },
  version: { color: colors.faint, fontSize: 12, textAlign: "center" },
});
