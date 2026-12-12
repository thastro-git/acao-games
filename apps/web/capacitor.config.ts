import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "br.net.jlsistemas.acaogames",
  appName: "Ação Games",
  webDir: "dist",
  android: { allowMixedContent: false },
  plugins: {
    LocalNotifications: { iconColor: "#7c3aed" },
    // Tela até as bordas com ícones claros na barra de status (o app é escuro).
    SystemBars: { insetsHandling: "css", style: "DARK", initialViewportFitValueHint: "cover" },
  },
};

export default config;
