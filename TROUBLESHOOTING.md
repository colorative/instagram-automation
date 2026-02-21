# Troubleshooting Guide 🔧

Common issues and how to fix them.

---

## Instagram API Issues

### ❌ "Invalid OAuth access token"

**Cause:** Token expired or invalid

**Solution:**
1. Go to https://developers.facebook.com/tools/explorer
2. Select your app
3. Click "Generate Access Token"
4. Select all required permissions
5. Copy new token to `.env` file
6. Restart servers

**Time to fix:** 2 minutes

---

### ❌ "Instagram account not found"

**Cause:** Instagram not linked to Facebook Page

**Solution:**
1. Go to your Facebook Page
2. Settings → Instagram
3. Click "Connect Account"
4. Log in with Instagram
5. Verify connection successful
6. Get new Business Account ID from Graph API Explorer

**Time to fix:** 3 minutes

---

### ❌ "Rate limit exceeded"

**Cause:** Too many API calls (200/hour limit)

**Solution:**
1. Wait 1 hour for limit to reset
2. Reduce posting frequency in settings
3. Check for any loops making repeated calls

**Prevention:**
- Don't refresh dashboard too frequently
- Limit automated checks to every 30 seconds
- Monitor API usage in Graph API Explorer

---

### ❌ "Permission denied" or "Insufficient permissions"

**Cause:** Missing required permissions

**Solution:**
1. Go to Graph API Explorer
2. Generate new token with these permissions:
   - ✅ instagram_basic
   - ✅ instagram_content_publish
   - ✅ pages_read_engagement
   - ✅ pages_show_list
3. Update `.env` with new token
4. Restart servers

---

## Dashboard Issues

### ❌ Dashboard won't load / Blank page

**Cause:** Servers not running or port conflict

**Solution:**
1. Check both servers are running:
   ```bash
   # Check processes
   lsof -ti:3000  # Backend
   lsof -ti:3001  # Dashboard
   ```

2. If ports are in use, kill processes:
   ```bash
   kill $(lsof -ti:3000)
   kill $(lsof -ti:3001)
   ```

3. Restart servers:
   ```bash
   npm run dev
   cd dashboard && npm run dev
   ```

---

### ❌ "Cannot connect to backend API"

**Cause:** Backend server not running or wrong URL

**Solution:**
1. Verify backend is running on port 3000
2. Check `dashboard/.env.local`:
   ```env
   NEXT_PUBLIC_API_URL=http://localhost:3000
   ```
3. Test backend: `curl http://localhost:3000/health`
4. Check browser console for errors

---

### ❌ Login doesn't work

**Cause:** Wrong credentials or session issue

**Solution:**
1. Use correct credentials:
   - Username: `admin`
   - Password: `admin123`
2. Clear browser cookies
3. Try incognito/private window
4. Check `dashboard/.env.local` has `NEXTAUTH_SECRET`

---

### ❌ Sidebar menu missing

**Cause:** Page not wrapped with DashboardLayout

**Solution:**
- This should be fixed now
- If still missing, clear browser cache
- Hard refresh: Cmd+Shift+R (Mac) or Ctrl+Shift+R (Windows)

---

## Database Issues

### ❌ "Database connection failed"

**Cause:** Supabase credentials incorrect or network issue

**Solution:**
1. Check `.env` file has correct Supabase credentials:
   ```env
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_DATABASE_URL=postgresql://postgres:password@db.your-project.supabase.co:5432/postgres
   ```
2. Test connection:
   ```bash
   npx tsx scripts/setup-supabase.ts
   ```
3. Verify Supabase project is active
4. Check internet connection

---

### ❌ "Table does not exist"

**Cause:** Database migrations not run

**Solution:**
```bash
npx tsx scripts/run-migration.ts
```

Or manually run migrations in Supabase SQL Editor.

---

## Posting Issues

### ❌ "Failed to publish post"

**Possible causes and solutions:**

**1. Image format issue**
- Use JPG or PNG only
- Max file size: 8MB
- Min resolution: 320px

**2. Caption too long**
- Instagram limit: 2,200 characters
- Reduce caption length

**3. Rate limit**
- Max 25 posts/day (new apps)
- Wait 24 hours

**4. Invalid aspect ratio**
- Use 1:1 (square), 4:5 (portrait), or 1.91:1 (landscape)
- Check image processing settings

---

### ❌ Posts stuck in "Scheduled" status

**Cause:** Queue system not running or Redis issue

**Solution:**
1. Redis is optional - posts can be published directly
2. Check backend logs for errors
3. Manually trigger publish from dashboard
4. Verify scheduled time is in the past

---

## Test Script Issues

### ❌ Test script fails with "MODULE_NOT_FOUND"

**Cause:** Dependencies not installed

**Solution:**
```bash
npm install
```

---

### ❌ Test script shows "Connection timeout"

**Cause:** Network issue or wrong credentials

**Solution:**
1. Check internet connection
2. Verify credentials in `.env`
3. Try again in a few minutes
4. Check if Instagram/Facebook is down

---

## General Issues

### ❌ "Port already in use"

**Solution:**
```bash
# Find and kill process on port 3000
lsof -ti:3000 | xargs kill

# Find and kill process on port 3001
lsof -ti:3001 | xargs kill
```

---

### ❌ Changes to .env not taking effect

**Solution:**
1. Restart both servers
2. Make sure you edited the correct `.env` file
3. Check for typos in variable names
4. No spaces around `=` sign

---

### ❌ "Cannot find module" errors

**Solution:**
```bash
# Reinstall dependencies
rm -rf node_modules package-lock.json
npm install

# For dashboard
cd dashboard
rm -rf node_modules package-lock.json
npm install
```

---

## Still Having Issues?

### Debug Steps:

1. **Check logs:**
   - Backend: Look at terminal running `npm run dev`
   - Dashboard: Check browser console (F12)

2. **Verify setup:**
   ```bash
   # Test Instagram connection
   npx tsx scripts/test-instagram-connection.ts
   
   # Test database
   npx tsx scripts/setup-supabase.ts
   ```

3. **Check all credentials:**
   - Instagram access token
   - Instagram business account ID
   - Supabase credentials
   - Dribbble credentials

4. **Try fresh start:**
   ```bash
   # Stop all servers
   # Kill all node processes
   killall node
   
   # Restart
   npm run dev
   cd dashboard && npm run dev
   ```

---

## Quick Fixes Checklist

When something breaks, try these in order:

- [ ] Restart servers
- [ ] Clear browser cache
- [ ] Check `.env` file
- [ ] Run test scripts
- [ ] Check logs for errors
- [ ] Verify credentials
- [ ] Check internet connection
- [ ] Try incognito window
- [ ] Reinstall dependencies
- [ ] Check Instagram/Facebook status

---

## Getting Help

If you're still stuck:

1. Check the error message carefully
2. Search for the error in this guide
3. Review the setup guides:
   - `EASY_INSTAGRAM_SETUP.md`
   - `INSTAGRAM_CHECKLIST.md`
4. Check if services are down:
   - https://status.fb.com (Facebook/Instagram)
   - https://status.supabase.com (Supabase)

---

**Most issues are solved by:**
1. Restarting servers
2. Regenerating access token
3. Checking credentials in `.env`

Good luck! 🍀
