# Facebook App Creation - Visual Guide

This guide shows you exactly what you'll see in the current Facebook interface.

---

## Step 1: Create App

### What You'll See:
1. Go to https://developers.facebook.com/apps
2. Click **"Create App"** button
3. You'll see app type selection

### Choose:
- ✅ **"Business"** (not Consumer or Other)

---

## Step 2: Select Use Case

### What You'll See:
A page titled **"Add use cases"** with many options

### Choose:
✅ **"Share or create fundraisers on Facebook and Instagram"**

**Why this one?**
- Includes Instagram API automatically
- Allows content publishing
- Perfect for automation

**Don't choose:**
- ❌ "Publish posts, view insights..." (too limited)
- ❌ "Manage messaging & content..." (for messaging only)
- ❌ Other options (not for posting)

---

## Step 3: Publishing Requirements

### What You'll See:
A page showing:
- Business verification (Required for 1 use case)
- App Review (Required for 1 use case)

### What to Do:
✅ **Click "Next"** - You can skip these for development!

**Why skip?**
- Not needed for Development Mode
- You can use your own account without verification
- Only needed when going public

---

## Step 4: App Details

### What You'll See:
Form asking for:
- App name
- Contact email

### Fill In:
- **App Name**: "Instagram Automation" (or your choice)
- **Contact Email**: Your email address

### Then:
✅ Click **"Create App"**

---

## Step 5: App Dashboard

### What You'll See:
Your app dashboard with:
- Left sidebar menu
- "App customization and requirements" section
- Various tasks to complete

### What to Do:
✅ **Ignore the tasks for now!**

You don't need to:
- ❌ Customize use cases
- ❌ Complete testing requirements
- ❌ Do business verification
- ❌ Submit for app review

**Why?** You're in Development Mode - these are only for production!

---

## Step 6: Get Your Access Token

### Where to Go:
**Graph API Explorer**: https://developers.facebook.com/tools/explorer

### What You'll See:
- Dropdown to select your app
- "Generate Access Token" button
- Query box
- Results area

### Steps:
1. **Select your app** from the dropdown (top right)
2. Click **"Generate Access Token"**
3. **Select permissions** when prompted:
   - ✅ instagram_basic
   - ✅ instagram_content_publish
   - ✅ pages_read_engagement
   - ✅ pages_show_list
4. Click **"Generate Access Token"**
5. **Copy the token** (long string starting with "EAAG...")

---

## Step 7: Get Business Account ID

### Still in Graph API Explorer:

#### Part A: Get Page ID
1. In the query box, type: `/me/accounts`
2. Click **"Submit"**
3. Look in the results for your Facebook Page
4. Copy the **"id"** field

#### Part B: Get Instagram ID
1. In the query box, type: `/{page-id}?fields=instagram_business_account`
   - Replace `{page-id}` with the ID you just copied
2. Click **"Submit"**
3. Copy the **"instagram_business_account"** → **"id"** value

---

## Common Questions

### Q: I don't see "Add Product" button
**A:** You don't need it! The product is automatically added when you select the use case during app creation.

### Q: Where do I add Instagram Graph API?
**A:** It's already added! When you selected "Share or create fundraisers on Facebook and Instagram", it was added automatically.

### Q: Do I need to complete all the customization tasks?
**A:** No! Those are only for production. You can use the app in Development Mode without completing them.

### Q: What about OAuth Redirect URIs?
**A:** You don't need them! We're using Graph API Explorer to get tokens directly, which skips the OAuth flow.

### Q: Do I need Business Verification?
**A:** Not for development! Only needed when you want to publish the app publicly.

### Q: How do I know if Instagram API is added?
**A:** If you can generate a token with Instagram permissions in Graph API Explorer, it's working!

---

## Troubleshooting

### Can't find my app in Graph API Explorer
1. Make sure you're logged into the same Facebook account
2. Refresh the page
3. Check if app was created successfully in https://developers.facebook.com/apps

### Can't select Instagram permissions
1. Make sure you selected the right use case during app creation
2. Try creating a new app if needed
3. Verify your Instagram is linked to a Facebook Page

### Token generation fails
1. Make sure Instagram is connected to Facebook Page
2. Verify you're selecting the correct permissions
3. Try logging out and back in to Facebook

---

## Summary

**What you need to do:**
1. ✅ Create app with "Business" type
2. ✅ Select "Share or create fundraisers..." use case
3. ✅ Skip publishing requirements (click Next)
4. ✅ Fill in app name and email
5. ✅ Use Graph API Explorer to get token
6. ✅ Get Business Account ID from Graph API Explorer

**What you DON'T need to do:**
- ❌ Add Instagram Product manually (it's automatic)
- ❌ Complete customization tasks
- ❌ Business verification
- ❌ App review
- ❌ OAuth redirect URIs
- ❌ Testing requirements

**You're in Development Mode - it just works!** 🎉

---

## Next Steps

Once you have:
- ✅ Access token
- ✅ Business Account ID

Go back to **EASY_INSTAGRAM_SETUP.md** and continue with "Configure Your App" section!
