import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  typedRoutes: false,
  webpack(settings) {
    settings.resolve.extensionAlias = {
      ...settings.resolve.extensionAlias,
      ".js": [".ts", ".tsx", ".js", ".jsx"],
    };
    return settings;
  },
};
export default config;
