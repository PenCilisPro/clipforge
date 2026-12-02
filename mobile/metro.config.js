// The repo root has its own node_modules (the Next.js frontend, on React 18).
// Block it so Metro's upward lookup can never pick up a second copy of react
// from the parent directory. Nested node_modules inside this app still work.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const parentModules = path.resolve(__dirname, "..", "node_modules");
config.resolver.blockList = [
  new RegExp(`^${parentModules.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}[\\\\/].*`),
];

module.exports = config;
