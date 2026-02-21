#!/usr/bin/env tsx

import { config as dotenvConfig } from 'dotenv';

// Load environment variables first
dotenvConfig();

async function testDribbbleAPI() {
  console.log('🧪 Testing Dribbble API access...\n');

  const clientId = process.env.DRIBBBLE_CLIENT_ID;
  const clientSecret = process.env.DRIBBBLE_CLIENT_SECRET;

  console.log('Client ID:', clientId ? 'SET' : 'NOT SET');
  console.log('Client Secret:', clientSecret ? 'SET' : 'NOT SET');

  // Test public API access
  try {
    console.log('\n🔍 Testing public shots API...');
    
    const response = await fetch('https://api.dribbble.com/v2/shots?per_page=5', {
      headers: {
        'Authorization': `Bearer ${clientId}`, // Try using client ID as token
        'Content-Type': 'application/json'
      }
    });

    console.log('Response status:', response.status);
    console.log('Response headers:', Object.fromEntries(response.headers.entries()));

    if (response.ok) {
      const data = await response.json();
      console.log('✅ API call successful!');
      console.log('Number of shots:', data.length || 0);
      if (data.length > 0) {
        console.log('First shot:', {
          id: data[0].id,
          title: data[0].title,
          author: data[0].user?.name
        });
      }
    } else {
      const errorText = await response.text();
      console.log('❌ API call failed:', errorText);
    }

  } catch (error) {
    console.error('❌ Request failed:', error);
  }

  // Test without authentication (public access)
  try {
    console.log('\n🔍 Testing public access without auth...');
    
    const response = await fetch('https://api.dribbble.com/v2/shots?per_page=5');

    console.log('Response status:', response.status);

    if (response.ok) {
      const data = await response.json();
      console.log('✅ Public API call successful!');
      console.log('Number of shots:', data.length || 0);
    } else {
      const errorText = await response.text();
      console.log('❌ Public API call failed:', errorText);
    }

  } catch (error) {
    console.error('❌ Public request failed:', error);
  }
}

testDribbbleAPI().catch(console.error);