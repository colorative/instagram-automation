# Setup Complete - Instagram Automation System

## ✅ What's Been Done

### 1. Instagram API Setup Guide Created
- **File**: `INSTAGRAM_SETUP_GUIDE.md`
- Complete step-by-step instructions for setting up Instagram API access
- Includes Facebook App creation, token generation, and permissions setup

### 2. Instagram Connection Test Script
- **File**: `scripts/test-instagram-connection.ts`
- Tests your Instagram API credentials
- Verifies account access and permissions
- Shows account stats and recent posts

### 3. Dashboard Menu Fixed
- Created `/schedule` page - View and manage scheduled posts
- Created `/media` page - Browse media library with stats
- Both pages now work properly in the dashboard

### 4. Caption Generation Updated
- Now uses original Dribbble descriptions (no AI credits used)
- Proper designer attribution maintained
- Hashtags generated from design tags

### 5. Dribbble Credentials Updated
- New OAuth credentials configured in `.env`

## 🚀 Next Steps to Get Instagram Working

### Step 1: Set Up Instagram Business Account
Follow the guide in `INSTAGRAM_SETUP_GUIDE.md`:
1. Convert your Instagram account to Business/Creator
2. Create a Facebook Page and link it
3. Create a Facebook App
4. Get your access token and business account ID

### Step 2: Add Instagram Credentials to .env
```env
# Add these to your .env file:
INSTAGRAM_ACCESS_TOKEN=your-access-token-here
INSTAGRAM_BUSINESS_ACCOUNT_ID=your-business-account-id-here

# Optional but recommended:
FACEBOOK_APP_ID=your-app-id
FACEBOOK_APP_SECRET=your-app-secret
```

### Step 3: Test Your Instagram Connection
```bash
npx tsx scripts/test-instagram-connection.ts
```

This will verify:
- ✅ Access token is valid
- ✅ Business account is accessible
- ✅ Permissions are correct
- ✅ Can fetch account info and media

### Step 4: Start Using the System

Once Instagram is connected, you can:

1. **Dashboard** (http://localhost:3001)
   - View system stats
   - Monitor automation status
   - Check system health

2. **Post Review** (http://localhost:3001/posts)
   - Review ingested designs
   - Approve/reject posts
   - Edit captions and hashtags

3. **Schedule** (http://localhost:3001/schedule)
   - View scheduled posts calendar
   - See upcoming posts
   - Manage posting schedule

4. **Media** (http://localhost:3001/media)
   - Browse all media
   - View post performance
   - Filter by status

5. **Settings** (http://localhost:3001/settings)
   - Configure automation mode
   - Set content filters
   - Adjust system settings

## 📝 Important Notes

### Instagram API Limitations
- **Rate Limit**: 200 calls per hour
- **Daily Posts**: 25 posts/day (new apps), 50+ after review
- **Token Expiry**: Long-lived tokens last 60 days
- **Content Requirements**: 
  - JPG/PNG format
  - Min 320px resolution
  - Max 8MB file size
  - Aspect ratios: 1:1, 4:5, or 1.91:1

### App Review Required for Production
For production use, submit your Facebook App for review:
- Request `instagram_basic` permission
- Request `instagram_content_publish` permission
- Request `pages_read_engagement` permission
- Provide use case and demo video
- Approval takes 3-5 business days

### Token Refresh
Long-lived tokens expire after 60 days. You'll need to:
1. Monitor token expiration
2. Implement automatic refresh
3. Or manually generate new tokens

## 🔧 Troubleshooting

### "Invalid OAuth access token"
- Token expired - generate a new one
- Token doesn't have required permissions
- Instagram account not linked to Facebook Page

### "Instagram account not found"
- Account not converted to Business/Creator
- Account not linked to Facebook Page
- Wrong Business Account ID

### "Rate limit exceeded"
- Wait for rate limit to reset (1 hour)
- Reduce posting frequency
- Implement exponential backoff

### Dashboard pages not loading
- Make sure both servers are running:
  - Backend: `npm run dev` (port 3000)
  - Dashboard: `cd dashboard && npm run dev` (port 3001)
- Check browser console for errors
- Verify you're logged in (admin/admin123)

## 📚 Documentation Files

1. **INSTAGRAM_SETUP_GUIDE.md** - Complete Instagram API setup
2. **CAPTION_GENERATION_UPDATE.md** - Caption generation changes
3. **SETUP_GUIDE.md** - General system setup
4. **SUPABASE_SETUP.md** - Database setup
5. **README.md** - Project overview

## 🎯 Quick Start Checklist

- [ ] Instagram account converted to Business
- [ ] Facebook Page created and linked
- [ ] Facebook App created
- [ ] Access token generated
- [ ] Business Account ID obtained
- [ ] Credentials added to .env
- [ ] Connection test passed
- [ ] Dashboard accessible
- [ ] Ready to start posting!

## 💡 Tips for Success

1. **Start Small**: Test with manual posts first
2. **Monitor Limits**: Keep an eye on rate limits
3. **Quality Over Quantity**: Focus on good content
4. **Proper Attribution**: Always credit designers
5. **Engage**: Respond to comments and messages
6. **Analytics**: Track what works and adjust

## 🆘 Need Help?

If you encounter issues:
1. Check the troubleshooting section above
2. Review the setup guides
3. Run the test scripts to diagnose
4. Check server logs for errors
5. Verify all credentials are correct

## 🎉 You're All Set!

Once you complete the Instagram setup steps, your automation system will be fully operational. The dashboard is ready, caption generation is optimized, and all the infrastructure is in place.

Happy automating! 🚀
