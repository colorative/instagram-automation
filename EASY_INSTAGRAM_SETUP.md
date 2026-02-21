# Easy Instagram Setup - 10 Minutes to Posting! 🚀

This is the simplified guide that skips all the complex OAuth stuff and gets you posting quickly.

---

## Prerequisites (5 minutes)

### 1. Convert Instagram to Business Account
1. Open Instagram app on your phone
2. Go to **Settings** → **Account** → **Switch to Professional Account**
3. Choose **"Business"**
4. Complete the setup (skip linking Facebook Page for now)

### 2. Create a Facebook Page
1. Go to https://www.facebook.com/pages/create
2. Create a simple page (any name, any category)
3. Once created, go to **Page Settings** → **Instagram**
4. Click **"Connect Account"** and log in with your Instagram

✅ **Done!** Your Instagram is now linked to Facebook.

---

## Get Your Access Token (3 minutes)

> 💡 **Need help navigating Facebook?** See [FACEBOOK_APP_GUIDE.md](FACEBOOK_APP_GUIDE.md) for a visual walkthrough!

### Step 1: Create Facebook App
1. Go to https://developers.facebook.com/apps
2. Click **"Create App"**
3. Choose **"Business"** type
4. Select use case: **"Share or create fundraisers on Facebook and Instagram"**
   - This automatically adds Instagram Graph API to your app
5. Fill in:
   - **App Name**: "Instagram Automation" (or any name)
   - **Contact Email**: Your email
6. Click **"Create App"**
7. You'll see a dashboard with customization tasks - you can skip these for now

✅ **Instagram Graph API is now automatically added to your app!**

### Step 2: Get Your Token (THE EASY WAY!)
1. Go to **Graph API Explorer**: https://developers.facebook.com/tools/explorer
2. In the top right, select **your app** from the dropdown
3. Click **"Generate Access Token"**
4. When prompted, select these permissions:
   - ✅ `instagram_basic`
   - ✅ `instagram_content_publish`
   - ✅ `pages_read_engagement`
   - ✅ `pages_show_list`
5. Click **"Generate Access Token"**
6. **Copy the token** (it's a long string starting with "EAAG...")

### Step 3: Get Your Instagram Business Account ID
1. Still in Graph API Explorer
2. In the query box, type: `/me/accounts`
3. Click **"Submit"**
4. Find your Facebook Page in the results, copy its **"id"**
5. Now type: `/{page-id}?fields=instagram_business_account` (replace {page-id} with the ID you just copied)
6. Click **"Submit"**
7. Copy the **"instagram_business_account" id**

✅ **Done!** You now have both credentials.

---

## Configure Your App (2 minutes)

### Add Credentials to .env File

Open your `.env` file and add:

```env
# Instagram API Configuration
INSTAGRAM_ACCESS_TOKEN=paste-your-long-token-here
INSTAGRAM_BUSINESS_ACCOUNT_ID=paste-your-instagram-id-here
```

**Example:**
```env
INSTAGRAM_ACCESS_TOKEN=EAAGm7ZBl4ZC8BO7ZCqL9vwZBZCxKj...
INSTAGRAM_BUSINESS_ACCOUNT_ID=17841405309211844
```

Save the file!

---

## Test Your Connection (1 minute)

Run the test script:

```bash
npx tsx scripts/test-instagram-connection.ts
```

You should see:
```
✅ Account info retrieved successfully!
   Username: @yourusername
   Followers: 123
   Posts: 45
```

If you see this, **YOU'RE DONE!** 🎉

---

## Start Posting!

Your system is now ready to post to Instagram!

### Access Your Dashboard
1. Make sure servers are running:
   ```bash
   # Terminal 1 - Backend
   npm run dev
   
   # Terminal 2 - Dashboard  
   cd dashboard && npm run dev
   ```

2. Open: http://localhost:3001
3. Login: `admin` / `admin123`

### Your First Post
1. Go to **Post Review** page
2. Review and approve a post
3. It will be scheduled and posted automatically!

---

## Important Notes

### Token Expiration
- Your token expires in **60 days**
- When it expires, just repeat Step 3 to get a new one
- Takes 2 minutes to refresh

### Rate Limits
- **200 API calls per hour** (plenty for automation)
- **25 posts per day** (for new apps)
- After using for a while, limit increases to 50+

### Development Mode
- Your app is in "Development Mode"
- Perfect for personal use
- No app review needed
- Works with up to 5 Instagram accounts

### Going to Production (Optional)
If you want to use this with other people's accounts:
1. Submit app for review
2. Get permissions approved
3. Takes 3-5 business days

For personal use, **Development Mode is perfect!**

---

## Troubleshooting

### "Invalid OAuth access token"
- Token expired → Get a new one from Graph API Explorer
- Takes 2 minutes

### "Instagram account not found"  
- Make sure Instagram is linked to Facebook Page
- Check you copied the correct Business Account ID

### "Rate limit exceeded"
- Wait 1 hour for limit to reset
- Or reduce posting frequency

### Test script fails
- Check credentials in `.env` are correct
- Make sure no extra spaces in the values
- Verify Instagram is linked to Facebook Page

---

## Quick Reference

### Get New Token (When Expired)
1. Go to https://developers.facebook.com/tools/explorer
2. Select your app
3. Generate Access Token
4. Copy and paste into `.env`
5. Done!

### Check Token Expiration
Run the test script - it shows when your token expires:
```bash
npx tsx scripts/test-instagram-connection.ts
```

---

## That's It!

You're now ready to automate Instagram posting! 

**No OAuth redirects, no complex setup, just simple API access.** 🎉

For questions or issues, check the troubleshooting section above.

Happy automating! 🚀
