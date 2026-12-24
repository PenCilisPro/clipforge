import type { MetadataRoute } from "next";

/** Lets people add ClipForge to their Home Screen. iPhones only allow alerts from there. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ClipForge",
    short_name: "ClipForge",
    description: "Long videos into captioned vertical clips",
    id: "/dashboard",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#0d0d0d",
    theme_color: "#0d0d0d",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
