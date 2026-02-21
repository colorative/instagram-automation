import axios from 'axios';

const ACCESS_TOKEN = 'EAAM20VZB5yj4BQ8fgGXnpIWUB9S1jao32eic7T7AC3RmZBO9PZBCx3lZBqNQbulkz3QzAelkv7NSvXWM3Scze1qRCZAg6HIaloGiArDs09RCWkX0ZBZBOoV9qDZCUKKbpodf78m4CBzl7ybWLQ5hS74ZC12wLtzE2IarX5KKDSS3Qgl8DZCKAKcEKqgZAZBXXB4NxeoCHK8KAWvtCULEGvYhROO7Gdr9g2dFiVZA2P9NTwJaEZC9qIYxqytaZBbkCTmqSJWdMVSSyKrVZBWSutZCObFwUxUX5owLwW59IZC8H5teMZD';

async function checkToken() {
  console.log('🔍 Checking your access token...\n');

  try {
    // Check token info
    const debugResponse = await axios.get(
      'https://graph.facebook.com/v18.0/debug_token',
      {
        params: {
          input_token: ACCESS_TOKEN,
          access_token: ACCESS_TOKEN
        }
      }
    );

    const tokenData = debugResponse.data.data;
    console.log('✅ Token Information:');
    console.log(`   App ID: ${tokenData.app_id}`);
    console.log(`   Valid: ${tokenData.is_valid}`);
    console.log(`   User ID: ${tokenData.user_id}`);
    console.log(`   Expires: ${tokenData.expires_at ? new Date(tokenData.expires_at * 1000).toLocaleString() : 'Never'}`);
    console.log(`\n📋 Permissions granted:`);
    
    if (tokenData.scopes && tokenData.scopes.length > 0) {
      tokenData.scopes.forEach((scope: string) => {
        console.log(`   ✅ ${scope}`);
      });
    } else {
      console.log('   ⚠️  No scopes found');
    }

    // Check what we can access
    console.log('\n\n🔍 Testing what this token can access...\n');
    
    // Try to get user info
    try {
      const meResponse = await axios.get(
        'https://graph.facebook.com/v18.0/me',
        {
          params: {
            fields: 'id,name',
            access_token: ACCESS_TOKEN
          }
        }
      );
      console.log(`✅ User Info: ${meResponse.data.name} (ID: ${meResponse.data.id})`);
    } catch (error: any) {
      console.log(`❌ Cannot access user info: ${error.response?.data?.error?.message}`);
    }

    // Try to get accounts
    try {
      const accountsResponse = await axios.get(
        'https://graph.facebook.com/v18.0/me/accounts',
        {
          params: {
            access_token: ACCESS_TOKEN
          }
        }
      );
      console.log(`✅ Pages: Found ${accountsResponse.data.data?.length || 0} page(s)`);
      if (accountsResponse.data.data && accountsResponse.data.data.length > 0) {
        accountsResponse.data.data.forEach((page: any) => {
          console.log(`   - ${page.name} (ID: ${page.id})`);
        });
      }
    } catch (error: any) {
      console.log(`❌ Cannot access pages: ${error.response?.data?.error?.message}`);
    }

    console.log('\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('💡 NEXT STEPS:');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    
    const hasInstagramBasic = tokenData.scopes?.includes('instagram_basic');
    const hasInstagramPublish = tokenData.scopes?.includes('instagram_content_publish');
    const hasPagesShow = tokenData.scopes?.includes('pages_show_list');
    const hasPagesRead = tokenData.scopes?.includes('pages_read_engagement');
    
    if (!hasInstagramBasic || !hasInstagramPublish) {
      console.log('⚠️  Missing Instagram permissions!');
      console.log('   You need: instagram_basic, instagram_content_publish');
      console.log('\n   Go back to Graph API Explorer and regenerate token with these permissions.');
    }
    
    if (!hasPagesShow && !hasPagesRead) {
      console.log('⚠️  Missing Pages permissions!');
      console.log('   You need: pages_show_list or pages_read_engagement');
      console.log('\n   Go back to Graph API Explorer and regenerate token with these permissions.');
    }
    
    if (hasInstagramBasic && hasInstagramPublish && (hasPagesShow || hasPagesRead)) {
      console.log('✅ All required permissions are present!');
      console.log('\n   The issue might be that you don\'t have a Facebook Page yet,');
      console.log('   or your Instagram isn\'t connected to a Page.');
    }

  } catch (error: any) {
    console.error('\n❌ Error:', error.response?.data || error.message);
  }
}

checkToken();
