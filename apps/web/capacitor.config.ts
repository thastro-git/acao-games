import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "br.net.jlsistemas.acaogames",
  appName: "Ação Games",
  webDir: "dist",
  android: { allowMixedContent: false },
  plugins: {
    LocalNotifications: { iconColor: "#7c3aed" },
  },
};

export default config;
