# 🚀 START HERE - Instagram Automation System

Welcome! This guide will help you get started quickly.

---

## 📚 Documentation Overview

We have several guides depending on your needs:

### 🎯 **Quick Setup (Recommended)**
**[EASY_INSTAGRAM_SETUP.md](EASY_INSTAGRAM_SETUP.md)** - 10 minutes to posting!
- Simplest method
- No OAuth complexity
- Perfect for beginners
- **Start here!**

### ✅ **Step-by-Step Checklist**
**[INSTAGRAM_CHECKLIST.md](INSTAGRAM_CHECKLIST.md)** - Print and check off
- Visual checklist format
- Track your progress
- Don't miss any steps

### 📖 **Detailed Guide**
**[INSTAGRAM_SETUP_GUIDE.md](INSTAGRAM_SETUP_GUIDE.md)** - Complete reference
- In-depth explanations
- All configuration options
- Troubleshooting tips
- For advanced users

### 🔧 **Troubleshooting**
**[TROUBLESHOOTING.md](TROUBLESHOOTING.md)** - Fix common issues
- Error solutions
- Debug steps
- Quick fixes

### ⚡ **Quick Reference**
**[QUICK_START.md](QUICK_START.md)** - Commands and credentials
- Quick commands
- Credential reference
- Dashboard access

---

## 🎬 Getting Started (3 Steps)

### 1. Choose Your Guide
- **New to this?** → Start with [EASY_INSTAGRAM_SETUP.md](EASY_INSTAGRAM_SETUP.md)
- **Want checklist?** → Use [INSTAGRAM_CHECKLIST.md](INSTAGRAM_CHECKLIST.md)
- **Need details?** → Read [INSTAGRAM_SETUP_GUIDE.md](INSTAGRAM_SETUP_GUIDE.md)

### 2. Follow the Steps
- Convert Instagram to Business
- Create Facebook App
- Get access token
- Configure `.env` file
- Test connection

### 3. Start Using
- Access dashboard: http://localhost:3001
- Login: `admin` / `admin123`
- Start automating!

---

## 📋 What You'll Need

### Accounts
- ✅ Instagram account (will convert to Business)
- ✅ Facebook account
- ✅ Email address

### Time Required
- ⏱️ Setup: 10-15 minutes
- ⏱️ Testing: 2 minutes
- ⏱️ Total: ~15 minutes

### Technical Requirements
- ✅ Node.js installed
- ✅ This project cloned
- ✅ Dependencies installed (`npm install`)

---

## 🎯 Quick Start Commands

### Install Dependencies
```bash
npm install
cd dashboard && npm install
```

### Start Servers
```bash
# Terminal 1 - Backend
npm run dev

# Terminal 2 - Dashboard
cd dashboard && npm run dev
```

### Test Instagram Connection
```bash
npx tsx scripts/test-instagram-connection.ts
```

### Access Dashboard
Open: http://localhost:3001
Login: `admin` / `admin123`

---

## 📁 Project Structure

```
├── EASY_INSTAGRAM_SETUP.md      ← Start here!
├── INSTAGRAM_CHECKLIST.md       ← Step-by-step checklist
├── INSTAGRAM_SETUP_GUIDE.md     ← Detailed guide
├── TROUBLESHOOTING.md           ← Fix issues
├── QUICK_START.md               ← Quick reference
│
├── dashboard/                   ← Frontend dashboard
│   ├── src/app/                ← Pages
│   │   ├── page.tsx           ← Dashboard home
│   │   ├── posts/             ← Post review
│   │   ├── schedule/          ← Schedule view
│   │   ├── media/             ← Media library
│   │   └── settings/          ← Settings
│   └── .env.local             ← Dashboard config
│
├── src/                        ← Backend code
│   ├── services/              ← Business logic
│   ├── database/              ← Database layer
│   └── queue/                 ← Job processing
│
├── scripts/                    ← Utility scripts
│   ├── test-instagram-connection.ts
│   ├── test-dribbble.ts
│   └── setup-supabase.ts
│
└── .env                        ← Main configuration
```

---

## 🎨 Features

### ✅ What's Working
- Dashboard with all pages
- Instagram API integration ready
- Dribbble integration configured
- Caption generation (uses original descriptions)
- Database setup (Supabase)
- Image processing
- Post scheduling
- Media library

### 🔄 What You Need to Configure
- Instagram access token
- Instagram business account ID
- (Optional) Instagram posting credentials

---

## 🆘 Need Help?

### Common Issues
1. **Token expired** → See [TROUBLESHOOTING.md](TROUBLESHOOTING.md#-invalid-oauth-access-token)
2. **Can't connect** → See [TROUBLESHOOTING.md](TROUBLESHOOTING.md#-instagram-account-not-found)
3. **Dashboard issues** → See [TROUBLESHOOTING.md](TROUBLESHOOTING.md#dashboard-issues)

### Quick Fixes
```bash
# Restart servers
killall node
npm run dev
cd dashboard && npm run dev

# Test connection
npx tsx scripts/test-instagram-connection.ts

# Check logs
# Look at terminal output for errors
```

---

## 📝 Configuration Files

### Main Config: `.env`
```env
# Instagram (you'll add these)
INSTAGRAM_ACCESS_TOKEN=your-token-here
INSTAGRAM_BUSINESS_ACCOUNT_ID=your-id-here

# Dribbble (already configured)
DRIBBBLE_CLIENT_ID=f58IFZze2wFhMxQQ7-8a3jj0MIi24gY6tNZMAI7lx6Q
DRIBBBLE_CLIENT_SECRET=Qu2yN_wO8KL4FSd5z7PJ7aEqbeoa6lyxWZyiiOgKDoQ

# Supabase (already configured)
SUPABASE_URL=https://jjgqiybfhqsvfvzvzcuj.supabase.co
# ... other Supabase settings
```

### Dashboard Config: `dashboard/.env.local`
```env
NEXTAUTH_URL=http://localhost:3001
NEXTAUTH_SECRET=your-secret-key-here
ADMIN_PASSWORD=admin123
NEXT_PUBLIC_API_URL=http://localhost:3000
```

---

## 🎉 Success Checklist

You're ready when you can:
- [ ] Access dashboard at http://localhost:3001
- [ ] Login with admin/admin123
- [ ] See all menu items (Dashboard, Posts, Schedule, Media, Settings)
- [ ] Test script shows your Instagram account info
- [ ] No errors in terminal logs

---

## 🚀 Next Steps After Setup

1. **Test the system**
   - Review the dashboard
   - Check all pages load
   - Verify Instagram connection

2. **Configure settings**
   - Set automation mode
   - Configure posting schedule
   - Set content filters

3. **Start posting**
   - Review posts in dashboard
   - Approve posts
   - Monitor automation

---

## 💡 Pro Tips

1. **Token Management**
   - Tokens expire in 60 days
   - Set a calendar reminder
   - Takes 2 minutes to refresh

2. **Rate Limits**
   - 200 API calls per hour
   - 25 posts per day (new apps)
   - Monitor usage in dashboard

3. **Best Practices**
   - Start with manual review mode
   - Test with a few posts first
   - Monitor engagement
   - Adjust schedule based on results

---

## 📞 Support

### Documentation
- [EASY_INSTAGRAM_SETUP.md](EASY_INSTAGRAM_SETUP.md) - Setup guide
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md) - Fix issues
- [INSTAGRAM_CHECKLIST.md](INSTAGRAM_CHECKLIST.md) - Checklist

### Test Scripts
```bash
# Test Instagram
npx tsx scripts/test-instagram-connection.ts

# Test Dribbble
npx tsx scripts/test-dribbble.ts

# Test Database
npx tsx scripts/setup-supabase.ts
```

---

## 🎯 Ready to Start?

👉 **Go to [EASY_INSTAGRAM_SETUP.md](EASY_INSTAGRAM_SETUP.md)** and follow the steps!

You'll be posting to Instagram in 10 minutes! 🚀

---

**Questions? Check [TROUBLESHOOTING.md](TROUBLESHOOTING.md) first!**

Good luck! 🍀
