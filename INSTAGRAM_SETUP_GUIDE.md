# Instagram API Setup Guide

## Prerequisites

To post to Instagram programmatically, you need:
1. A Facebook Business Account
2. An Instagram Business or Creator Account
3. A Facebook App with Instagram Basic Display API access
4. An Access Token with proper permissions

## Step-by-Step Setup

### Step 1: Convert to Instagram Business Account

1. Open Instagram app on your phone
2. Go to Settings → Account
3. Switch to Professional Account
4. Choose "Business" or "Creator"
5. Complete the setup

### Step 2: Create a Facebook Page

1. Go to https://www.facebook.com/pages/create
2. Create a new Facebook Page
3. Link your Instagram Business account to this page:
   - Go to Page Settings → Instagram
   - Click "Connect Account"
   - Log in with your Instagram credentials

### Step 3: Create a Facebook App

1. Go to https://developers.facebook.com/apps
2. Click "Create App"
3. Choose "Business" as the app type
4. Fill in app details:
   - App Name: "Instagram Automation System"
   - Contact Email: Your email
5. Click "Create App"

### Step 4: Add Instagram Basic Display

1. In your app dashboard, click "Add Product"
2. Find "Instagram Basic Display" and click "Set Up"
3. Click "Create New App" in the Instagram Basic Display section
4. Accept the terms

### Step 5: Configure Instagram Basic Display

1. Go to Basic Display → Settings
2. Add OAuth Redirect URIs:
   ```
   https://localhost:3000/auth/instagram/callback
   http://localhost:3000/auth/instagram/callback
   ```
3. Add Deauthorize Callback URL:
   ```
   https://localhost:3000/auth/instagram/deauthorize
   ```
4. Add Data Deletion Request URL:
   ```
   https://localhost:3000/auth/instagram/delete
   ```
5. Save changes

### Step 6: Add Instagram Graph API (For Posting)

1. In your app dashboard, click "Add Product"
2. Find "Instagram Graph API" and click "Set Up"
3. This allows you to publish content to Instagram

### Step 7: Get Your Access Token

#### Option A: Using Graph API Explorer (Temporary Token)
1. Go to https://developers.facebook.com/tools/explorer
2. Select your app from the dropdown
3. Click "Generate Access Token"
4. Select permissions:
   - `instagram_basic`
   - `instagram_content_publish`
   - `pages_read_engagement`
   - `pages_show_list`
5. Copy the access token

#### Option B: Long-Lived Token (Recommended)
1. Get a short-lived token from Graph API Explorer
2. Exchange it for a long-lived token using this API call:
   ```bash
   curl -X GET "https://graph.facebook.com/v18.0/oauth/access_token?grant_type=fb_exchange_token&client_id=YOUR_APP_ID&client_secret=YOUR_APP_SECRET&fb_exchange_token=YOUR_SHORT_LIVED_TOKEN"
   ```
3. This gives you a token valid for 60 days

### Step 8: Get Your Instagram Business Account ID

1. Use the Graph API Explorer: https://developers.facebook.com/tools/explorer
2. Make a GET request to:
   ```
   /me/accounts
   ```
3. Find your Facebook Page ID
4. Then make a GET request to:
   ```
   /{page-id}?fields=instagram_business_account
   ```
5. Copy the Instagram Business Account ID

### Step 9: Configure Your Application

Add these to your `.env` file:

```env
# Instagram API Configuration
INSTAGRAM_ACCESS_TOKEN=your-long-lived-access-token-here
INSTAGRAM_BUSINESS_ACCOUNT_ID=your-instagram-business-account-id-here
INSTAGRAM_RATE_LIMIT=200
MAX_POSTS_PER_DAY=50

# Facebook App Credentials (for token refresh)
FACEBOOK_APP_ID=your-facebook-app-id
FACEBOOK_APP_SECRET=your-facebook-app-secret
```

## Testing Your Setup

Run this test script to verify your Instagram access:

```bash
npx tsx scripts/test-instagram-connection.ts
```

## Important Notes

### Rate Limits
- Instagram Graph API: 200 calls per hour per user
- Content Publishing: 25 posts per day (for new apps)
- After review: 50+ posts per day

### Token Expiration
- Short-lived tokens: Valid for 1 hour
- Long-lived tokens: Valid for 60 days
- You need to implement token refresh logic

### Content Requirements
- Images: JPG or PNG format
- Minimum resolution: 320px
- Maximum file size: 8MB
- Aspect ratios: 1:1 (square), 4:5 (portrait), 1.91:1 (landscape)

### App Review
For production use, you need to submit your app for review:
1. Go to App Review in your Facebook App dashboard
2. Request permissions:
   - `instagram_basic`
   - `instagram_content_publish`
   - `pages_read_engagement`
3. Provide use case and demo video
4. Wait for approval (usually 3-5 business days)

## Troubleshooting

### Error: "Invalid OAuth access token"
- Token expired - generate a new one
- Token doesn't have required permissions
- Instagram account not linked to Facebook Page

### Error: "Instagram account not found"
- Make sure account is converted to Business/Creator
- Verify account is linked to Facebook Page
- Check Business Account ID is correct

### Error: "Rate limit exceeded"
- Wait for rate limit to reset (1 hour)
- Reduce posting frequency
- Implement exponential backoff

## Alternative: Manual Token Generation Script

If you prefer, you can use this OAuth flow in your application:

1. User visits: `https://api.instagram.com/oauth/authorize?client_id={app-id}&redirect_uri={redirect-uri}&scope=user_profile,user_media&response_type=code`
2. User authorizes
3. Instagram redirects to your callback with a code
4. Exchange code for access token:
   ```bash
   curl -X POST https://api.instagram.com/oauth/access_token \
     -F client_id={app-id} \
     -F client_secret={app-secret} \
     -F grant_type=authorization_code \
     -F redirect_uri={redirect-uri} \
     -F code={code}
   ```

## Next Steps

After setup:
1. Test the connection with the test script
2. Start with manual posting to verify everything works
3. Enable automation mode once confident
4. Monitor rate limits and posting success rate
5. Implement token refresh before expiration
