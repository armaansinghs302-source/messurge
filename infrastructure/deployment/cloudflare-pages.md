# Cloudflare Pages Deployment (Admin Web Panel)

1. Connect the GitHub repository to **Cloudflare Pages** (Free tier — no credit card required).
2. Configure build settings:
   - **Root directory**: `admin`
   - **Build command**: `npm ci && npm run build`
   - **Build output directory**: `dist`
3. Add environment variable:
   - `VITE_API_BASE_URL=https://<your-backend-origin>/api/v1`
4. Use the provided `*.pages.dev` URL for staging/testing before attaching any custom domain.
