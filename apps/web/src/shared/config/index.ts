// Único lugar que lê variáveis de ambiente (manual, seção 8.4). Nada sensível entra aqui.
const config = {
  API: {
    BASE_URL: (import.meta.env.VITE_API_URL as string | undefined) || '/api',
  },
  APP: {
    VERSION: (import.meta.env.VITE_APP_VERSION as string | undefined) || '0.0.0',
  },
};

export default config;
