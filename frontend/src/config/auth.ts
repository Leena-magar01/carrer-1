const DEFAULT_GOOGLE_CLIENT_ID =
  '1093161138080-2k4uv3qtc4df78dukte5f44t4mcdl9aa.apps.googleusercontent.com';

const envClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();

export const GOOGLE_CLIENT_ID =
  envClientId && envClientId !== 'your_google_client_id_here'
    ? envClientId
    : DEFAULT_GOOGLE_CLIENT_ID;
