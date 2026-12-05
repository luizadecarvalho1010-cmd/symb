import { defineConfig } from "wxt";

export default defineConfig({
  srcDir: "src",
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "symb",
    description: "Salve páginas, trechos e imagens na sua biblioteca symb.",
    // Permissões mínimas: a extensão só lê uma página quando você pede (clique, atalho ou menu).
    permissions: ["activeTab", "scripting", "contextMenus", "storage", "alarms"],
    // localhost já liberado para desenvolvimento; o domínio do seu app é pedido nas opções.
    host_permissions: ["http://localhost/*", "http://127.0.0.1/*"],
    optional_host_permissions: ["https://*/*", "http://*/*"],
    action: { default_title: "Salvar no symb" },
    commands: {
      _execute_action: {
        suggested_key: { default: "Alt+Shift+S" },
        description: "Salvar a página atual no symb",
      },
    },
    icons: { 16: "icon/16.png", 32: "icon/32.png", 48: "icon/48.png", 128: "icon/128.png" },
  },
});
