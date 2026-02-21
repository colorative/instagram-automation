# Instagram Setup Checklist ✅

Follow this checklist to get your Instagram automation working!

---

## Part 1: Instagram & Facebook Setup

### ☐ Step 1: Convert Instagram to Business
- [ ] Open Instagram app
- [ ] Go to Settings → Account
- [ ] Switch to Professional Account
- [ ] Choose "Business"
- [ ] Complete setup

### ☐ Step 2: Create Facebook Page  
- [ ] Go to https://www.facebook.com/pages/create
- [ ] Create a page (any name/category)
- [ ] Go to Page Settings → Instagram
- [ ] Connect your Instagram account

---

## Part 2: Facebook App Setup

### ☐ Step 3: Create Facebook App
- [ ] Go to https://developers.facebook.com/apps
- [ ] Click "Create App"
- [ ] Choose "Business" type
- [ ] Select use case: "Share or create fundraisers on Facebook and Instagram"
- [ ] Enter app name and email
- [ ] Click "Create App"
- [ ] Skip the customization tasks (you can do them later)

**Note:** Instagram Graph API is automatically added when you select the use case!

---

## Part 3: Get Your Credentials

### ☐ Step 4: Get Access Token
- [ ] Go to https://developers.facebook.com/tools/explorer
- [ ] Select your app from dropdown
- [ ] Click "Generate Access Token"
- [ ] Select permissions:
  - [ ] instagram_basic
  - [ ] instagram_content_publish
  - [ ] pages_read_engagement
  - [ ] pages_show_list
- [ ] Copy the token (starts with "EAAG...")

### ☐ Step 5: Get Business Account ID
- [ ] In Graph API Explorer, query: `/me/accounts`
- [ ] Copy your page ID
- [ ] Query: `/{page-id}?fields=instagram_business_account`
- [ ] Copy the instagram_business_account ID

---

## Part 4: Configure Your App

### ☐ Step 6: Add to .env File
- [ ] Open `.env` file
- [ ] Add `INSTAGRAM_ACCESS_TOKEN=your-token`
- [ ] Add `INSTAGRAM_BUSINESS_ACCOUNT_ID=your-id`
- [ ] Save file

---

## Part 5: Test & Launch

### ☐ Step 7: Test Connection
- [ ] Run: `npx tsx scripts/test-instagram-connection.ts`
- [ ] Verify you see your account info
- [ ] Check for any errors

### ☐ Step 8: Start Servers
- [ ] Terminal 1: `npm run dev` (backend)
- [ ] Terminal 2: `cd dashboard && npm run dev` (frontend)
- [ ] Both servers running successfully

### ☐ Step 9: Access Dashboard
- [ ] Open http://localhost:3001
- [ ] Login with admin/admin123
- [ ] Verify all pages load correctly

---

## 🎉 You're Done!

All checkboxes checked? You're ready to start automating Instagram posts!

### Next Steps:
1. Review posts in the dashboard
2. Approve posts for publishing
3. Monitor your automation

### Need Help?
- See **EASY_INSTAGRAM_SETUP.md** for detailed instructions
- Check **Troubleshooting** section if you have issues
- Run test script to verify everything works

---

## Quick Reference

**Test Connection:**
```bash
npx tsx scripts/test-instagram-connection.ts
```

**Start Servers:**
```bash
# Terminal 1
npm run dev

# Terminal 2  
cd dashboard && npm run dev
```

**Dashboard:**
- URL: http://localhost:3001
- Login: admin / admin123

**Token Refresh (every 60 days):**
1. Go to Graph API Explorer
2. Generate new token
3. Update .env file
4. Restart servers

---

## Troubleshooting

### ❌ Test script fails
- Check credentials in .env
- Verify Instagram linked to Facebook Page
- Make sure no extra spaces in values

### ❌ "Invalid token"
- Token expired → Generate new one
- Wrong permissions → Regenerate with correct permissions

### ❌ Dashboard won't load
- Check both servers are running
- Clear browser cache
- Check console for errors

### ❌ Can't post
- Verify token has `instagram_content_publish` permission
- Check rate limits (200/hour, 25/day)
- Ensure account is Business type

---

**Print this checklist and check off items as you complete them!** ✅
