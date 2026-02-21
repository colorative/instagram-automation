import dotenv from 'dotenv';
import axios from 'axios';

dotenv.config();

async function testInstagramConnection() {
  console.log('🔍 Testing Instagram API Connection...\n');

  const accessToken = process.env.INSTAGRAM_ACCESS_TOKEN;
  const businessAccountId = process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID;

  if (!accessToken) {
    console.error('❌ INSTAGRAM_ACCESS_TOKEN not found in .env file');
    console.log('\nPlease add your Instagram access token to .env:');
    console.log('INSTAGRAM_ACCESS_TOKEN=your-token-here\n');
    process.exit(1);
  }

  if (!businessAccountId) {
    console.error('❌ INSTAGRAM_BUSINESS_ACCOUNT_ID not found in .env file');
    console.log('\nPlease add your Instagram Business Account ID to .env:');
    console.log('INSTAGRAM_BUSINESS_ACCOUNT_ID=your-id-here\n');
    process.exit(1);
  }

  console.log('✅ Environment variables found');
  console.log(`   Access Token: ${accessToken.substring(0, 20)}...`);
  console.log(`   Business Account ID: ${businessAccountId}\n`);

  try {
    // Test 1: Get account info
    console.log('📋 Test 1: Fetching Instagram account info...');
    const accountResponse = await axios.get(
      `https://graph.facebook.com/v18.0/${businessAccountId}`,
      {
        params: {
          fields: 'id,username,name,profile_picture_url,followers_count,follows_count,media_count',
          access_token: accessToken
        }
      }
    );

    console.log('✅ Account info retrieved successfully!');
    console.log(`   Username: @${accountResponse.data.username}`);
    console.log(`   Name: ${accountResponse.data.name}`);
    console.log(`   Followers: ${accountResponse.data.followers_count}`);
    console.log(`   Following: ${accountResponse.data.follows_count}`);
    console.log(`   Posts: ${accountResponse.data.media_count}\n`);

    // Test 2: Check permissions
    console.log('🔐 Test 2: Checking access token permissions...');
    const debugResponse = await axios.get(
      'https://graph.facebook.com/v18.0/debug_token',
      {
        params: {
          input_token: accessToken,
          access_token: accessToken
        }
      }
    );

    const tokenData = debugResponse.data.data;
    console.log('✅ Token is valid!');
    console.log(`   App ID: ${tokenData.app_id}`);
    console.log(`   Expires: ${tokenData.expires_at ? new Date(tokenData.expires_at * 1000).toLocaleString() : 'Never'}`);
    console.log(`   Scopes: ${tokenData.scopes?.join(', ') || 'None'}\n`);

    // Test 3: Get recent media
    console.log('📸 Test 3: Fetching recent media...');
    const mediaResponse = await axios.get(
      `https://graph.facebook.com/v18.0/${businessAccountId}/media`,
      {
        params: {
          fields: 'id,caption,media_type,media_url,timestamp,like_count,comments_count',
          limit: 5,
          access_token: accessToken
        }
      }
    );

    if (mediaResponse.data.data && mediaResponse.data.data.length > 0) {
      console.log(`✅ Found ${mediaResponse.data.data.length} recent posts`);
      mediaResponse.data.data.forEach((post: any, index: number) => {
        console.log(`\n   Post ${index + 1}:`);
        console.log(`   - Type: ${post.media_type}`);
        console.log(`   - Likes: ${post.like_count || 0}`);
        console.log(`   - Comments: ${post.comments_count || 0}`);
        console.log(`   - Date: ${new Date(post.timestamp).toLocaleDateString()}`);
        if (post.caption) {
          const shortCaption = post.caption.substring(0, 50);
          console.log(`   - Caption: ${shortCaption}${post.caption.length > 50 ? '...' : ''}`);
        }
      });
    } else {
      console.log('ℹ️  No recent posts found (this is okay for new accounts)');
    }

    console.log('\n\n✅ All tests passed! Instagram API is properly configured.');
    console.log('\n📝 Next steps:');
    console.log('   1. You can now start posting to Instagram');
    console.log('   2. Make sure to monitor your rate limits');
    console.log('   3. Consider setting up token refresh for long-term use\n');

  } catch (error: any) {
    console.error('\n❌ Error testing Instagram connection:');
    
    if (error.response) {
      console.error(`   Status: ${error.response.status}`);
      console.error(`   Error: ${error.response.data.error?.message || 'Unknown error'}`);
      console.error(`   Type: ${error.response.data.error?.type || 'Unknown'}`);
      
      if (error.response.status === 400) {
        console.log('\n💡 Possible solutions:');
        console.log('   - Check if your access token is valid');
        console.log('   - Verify the Business Account ID is correct');
        console.log('   - Make sure the Instagram account is linked to a Facebook Page');
      } else if (error.response.status === 190) {
        console.log('\n💡 Token issue:');
        console.log('   - Your access token may have expired');
        console.log('   - Generate a new token from Facebook Graph API Explorer');
      }
    } else {
      console.error(`   ${error.message}`);
    }
    
    console.log('\n📖 See INSTAGRAM_SETUP_GUIDE.md for detailed setup instructions\n');
    process.exit(1);
  }
}

testInstagramConnection();
