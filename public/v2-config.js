/* ==========================================================================
   Meu Busão v2.0 — Configuração da API em Nuvem (Cloudflare Workers + D1)
   Após fazer deploy do diretório cloudflare-worker/, cole a URL abaixo
   (ex.: "https://meubusao-v2-api.SEU-USUARIO.workers.dev").
   Enquanto estiver vazio, o app usa automaticamente a API local (/api/v2/...)
   quando rodando no servidor Python ou modo local offline no navegador/APK.
   ========================================================================== */
window.MEUBUSAO_V2_CONFIG = {
  apiBaseUrl: "https://meubusao-v2-api.meubusao-bh.workers.dev",
};
