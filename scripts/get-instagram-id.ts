import axios from 'axios';

const ACCESS_TOKEN = 'EAAM20VZB5yj4BQ8fgGXnpIWUB9S1jao32eic7T7AC3RmZBO9PZBCx3lZBqNQbulkz3QzAelkv7NSvXWM3Scze1qRCZAg6HIaloGiArDs09RCWkX0ZBZBOoV9qDZCUKKbpodf78m4CBzl7ybWLQ5hS74ZC12wLtzE2IarX5KKDSS3Qgl8DZCKAKcEKqgZAZBXXB4NxeoCHK8KAWvtCULEGvYhROO7Gdr9g2dFiVZA2P9NTwJaEZC9qIYxqytaZBbkCTmqSJWdMVSSyKrVZBWSutZCObFwUxUX5owLwW59IZC8H5teMZD';

async function getInstagramBusinessAccountId() {
  console.log('🔍 Fetching your Instagram Business Account ID...\n');

  try {
    // Step 1: Get Facebook Pages
    console.log('Step 1: Getting your Facebook Pages...');
    const pagesResponse = await axios.get(
      'https://graph.facebook.com/v18.0/me/accounts',
      {
        params: {
          access_token: ACCESS_TOKEN
        }
      }
    );

    if (!pagesResponse.data.data || pagesResponse.data.data.length === 0) {
      console.error('❌ No Facebook Pages found!');
      console.log('\n💡 Make sure you have:');
      console.log('   1. Created a Facebook Page');
      console.log('   2. Connected your Instagram account to that Page');
      process.exit(1);
    }

    console.log(`✅ Found ${pagesResponse.data.data.length} Facebook Page(s):\n`);
    
    // Step 2: Get Instagram Business Account for each page
    for (const page of pagesResponse.data.data) {
      console.log(`📄 Page: ${page.name}`);
      console.log(`   Page ID: ${page.id}`);
      
      try {
        const igResponse = await axios.get(
          `https://graph.facebook.com/v18.0/${page.id}`,
          {
            params: {
              fields: 'instagram_business_account',
              access_token: ACCESS_TOKEN
            }
          }
        );

        if (igResponse.data.instagram_business_account) {
          const igAccountId = igResponse.data.instagram_business_account.id;
          console.log(`   ✅ Instagram Business Account ID: ${igAccountId}\n`);
          
          // Get Instagram account details
          const igDetailsResponse = await axios.get(
            `https://graph.facebook.com/v18.0/${igAccountId}`,
            {
              params: {
                fields: 'username,name,profile_picture_url',
                access_token: ACCESS_TOKEN
              }
            }
          );
          
          console.log(`   Instagram Username: @${igDetailsResponse.data.username}`);
          console.log(`   Instagram Name: ${igDetailsResponse.data.name}\n`);
          
          console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
          console.log('✅ SUCCESS! Add these to your .env file:');
          console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
          console.log(`INSTAGRAM_ACCESS_TOKEN=${ACCESS_TOKEN}`);
          console.log(`INSTAGRAM_BUSINESS_ACCOUNT_ID=${igAccountId}\n`);
          
          return;
        } else {
          console.log(`   ⚠️  No Instagram account connected to this page\n`);
        }
      } catch (error: any) {
        console.log(`   ❌ Error checking Instagram for this page: ${error.message}\n`);
      }
    }

    console.error('❌ No Instagram Business Account found on any of your pages!');
    console.log('\n💡 To fix this:');
    console.log('   1. Go to your Facebook Page settings');
    console.log('   2. Click "Instagram" in the left menu');
    console.log('   3. Click "Connect Account" and log in with your Instagram');

  } catch (error: any) {
    console.error('\n❌ Error:', error.response?.data || error.message);
    
    if (error.response?.status === 190) {
      console.log('\n💡 Token issue - try generating a new token');
    }
  }
}

getInstagramBusinessAccountId();
