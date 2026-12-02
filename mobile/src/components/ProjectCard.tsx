import { Image } from "expo-image";
import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { clipCount, duration, timeAgo } from "@/lib/format";
import { colors, radius } from "@/lib/theme";
import type { Project } from "@/lib/types";
import { projectStatus } from "./status";
import { Icon, Pill } from "./ui";

/** Feed card: big cover (best clip's frame), title, one line of meta. */
export function ProjectCard({ project }: { project: Project }) {
  const status = projectStatus(project);
  const count = clipCount(project);
  const meta = [
    project.status === "done" && project.project_mode !== "transcript"
      ? `${count} clip${count === 1 ? "" : "s"}`
      : null,
    duration(project.duration_seconds) || null,
    timeAgo(project.created_at),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Link href={`/project/${project.id}`} asChild>
      <Pressable style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}>
        <View style={styles.cover}>
          {project.cover?.thumbnail_url ? (
            <>
              {/* Clips are 9:16; blur-fill the 16:9 frame behind a centered crop. */}
              <Image
                source={project.cover.thumbnail_url}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                blurRadius={30}
              />
              <Image
                source={project.cover.thumbnail_url}
                style={styles.coverImage}
                contentFit="cover"
                transition={150}
              />
            </>
          ) : (
            <View style={styles.coverPlaceholder}>
              <Icon
                name={project.source_type === "url" ? "link" : "film"}
                size={28}
                color={colors.faint}
              />
            </View>
          )}
          {project.cover?.score != null && (
            <View style={styles.score}>
              <Icon name="flame.fill" size={12} color="#fff" />
              <Text style={styles.scoreText}>{project.cover.score}</Text>
            </View>
          )}
        </View>
        <View style={styles.body}>
          <Text style={styles.title} numberOfLines={2}>
            {project.title || project.source_url || "Untitled video"}
          </Text>
          <View style={styles.row}>
            {project.status !== "done" && (
              <Pill label={status.label} tone={status.tone} spinning={status.busy} />
            )}
            <Text style={styles.meta} numberOfLines={1}>
              {meta}
            </Text>
          </View>
        </View>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 22 },
  cover: {
    aspectRatio: 16 / 9,
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: colors.surface,
    alignItems: "center",
  },
  coverImage: { height: "100%", aspectRatio: 9 / 16 },
  coverPlaceholder: { flex: 1, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  score: {
    position: "absolute",
    right: 8,
    bottom: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(0,0,0,0.7)",
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  scoreText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  body: { paddingTop: 10, gap: 6 },
  title: { color: colors.text, fontSize: 16, fontWeight: "600", lineHeight: 21 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  meta: { color: colors.muted, fontSize: 13, flexShrink: 1 },
});
