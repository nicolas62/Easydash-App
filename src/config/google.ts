// OAuth client used by the Google Drive backup (Google Identity Services token model).
// Drive is called directly through its REST API with the OAuth token: no API key needed.
export const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
export const SCOPES = "https://www.googleapis.com/auth/drive.file";
