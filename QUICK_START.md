# Quick Start Guide

> 💡 **NEW!** For the easiest setup, see **[EASY_INSTAGRAM_SETUP.md](EASY_INSTAGRAM_SETUP.md)** - Get posting in 10 minutes!

## Instagram Setup (5 Steps)

### 1. Convert Instagram Account
- Open Instagram app → Settings → Account
- Switch to Professional Account → Choose Business

### 2. Create Facebook Page
- Go to https://www.facebook.com/pages/create
- Link Instagram: Page Settings → Instagram → Connect Account

### 3. Create Facebook App
- Go to https://developers.facebook.com/apps
- Create App → Business type
- Add "Instagram Graph API" product

### 4. Get Access Token
- Use Graph API Explorer: https://developers.facebook.com/tools/explorer
- Select your app
- Generate token with permissions:
  - `instagram_basic`
  - `instagram_content_publish`
  - `pages_read_engagement`

### 5. Get Business Account ID
- In Graph API Explorer, call: `/me/accounts`
- Get your Page ID
- Call: `/{page-id}?fields=instagram_business_account`
- Copy the Instagram Business Account ID

## Add to .env File

```env
INSTAGRAM_ACCESS_TOKEN=your-token-here
INSTAGRAM_BUSINESS_ACCOUNT_ID=your-id-here
```

## Test Connection

```bash
npx tsx scripts/test-instagram-connection.ts
```

## Access Dashboard

1. Start servers (if not running):
   ```bash
   # Terminal 1 - Backend
   npm run dev
   
   # Terminal 2 - Dashboard
   cd dashboard && npm run dev
   ```

2. Open browser: http://localhost:3001

3. Login:
   - Username: `admin`
   - Password: `admin123`

## Dashboard Pages

- **Dashboard** (/) - System overview and stats
- **Post Review** (/posts) - Review and approve posts
- **Schedule** (/schedule) - View scheduled posts
- **Media** (/media) - Browse media library
- **Settings** (/settings) - Configure system

## That's It!

You're ready to start automating Instagram posts! 🎉

For detailed instructions, see:
- `INSTAGRAM_SETUP_GUIDE.md` - Full Instagram setup
- `SETUP_COMPLETE.md` - Complete system overview
