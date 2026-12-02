import { Image } from "expo-image";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { duration } from "@/lib/format";
import { usePlayback } from "@/lib/playback";
import { colors, radius } from "@/lib/theme";
import type { Clip } from "@/lib/types";
import { isClipBusy } from "./status";
import { Icon } from "./ui";

/** Shorts-style 9:16 tile: frame, score badge, length, title underneath. */
export function ClipTile({
  clip,
  width,
  onPress,
}: {
  clip: Clip;
  width: number;
  onPress: () => void;
}) {
  const playable = clip.status === "ready";
  const { playback } = usePlayback(clip.id, playable);
  const busy = isClipBusy(clip);

  return (
    <Pressable
      onPress={onPress}
      disabled={!playable}
      accessibilityRole="button"
      accessibilityLabel={clip.title ?? "Clip"}
      style={({ pressed }) => [{ width }, pressed && { opacity: 0.8 }]}
    >
      <View style={[styles.frame, { width, height: (width * 16) / 9 }]}>
        {playback?.thumbnail_url ? (
          <Image source={playback.thumbnail_url} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
        ) : (
          <View style={styles.placeholder}>
            {busy ? (
              <>
                <ActivityIndicator color={colors.brand} />
                <Text style={styles.placeholderText}>
                  {clip.status === "queued" ? "Queued" : "Rendering"}
                </Text>
              </>
            ) : clip.status === "failed" ? (
              <>
                <Icon name="exclamationmark.triangle" color={colors.danger} />
                <Text style={styles.placeholderText}>Render failed</Text>
              </>
            ) : (
              <Icon name="play.rectangle" color={colors.faint} />
            )}
          </View>
        )}
        {clip.virality_score != null && (
          <View style={[styles.badge, { left: 6, top: 6 }]}>
            <Icon name="flame.fill" size={11} color={colors.brand} />
            <Text style={styles.badgeText}>{Math.round(clip.virality_score)}</Text>
          </View>
        )}
        <View style={[styles.badge, { right: 6, bottom: 6 }]}>
          <Text style={styles.badgeText}>{duration(clip.end_time - clip.start_time)}</Text>
        </View>
      </View>
      <Text style={styles.title} numberOfLines={2}>
        {clip.title || clip.hook_text || "Untitled clip"}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.surface },
  placeholder: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  placeholderText: { color: colors.muted, fontSize: 12 },
  badge: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(0,0,0,0.7)",
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeText: { color: "#fff", fontSize: 11, fontWeight: "700", fontVariant: ["tabular-nums"] },
  title: { color: colors.text, fontSize: 13, fontWeight: "500", lineHeight: 17, marginTop: 6 },
});
