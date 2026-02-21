#!/usr/bin/env tsx

import { config as dotenvConfig } from 'dotenv';

// Load environment variables first
dotenvConfig();

import { aiCaptionService } from '../src/services/ai-caption-service';
import { DesignShot } from '../src/types';

async function testDeepSeek() {
  console.log('🧪 Testing DeepSeek AI Caption Generation...\n');

  // Create a test design shot
  const testDesignShot: DesignShot = {
    id: 'test-deepseek-1',
    dribbbleId: 123456,
    title: 'Modern UI Dashboard Design',
    description: 'A clean and modern dashboard interface with beautiful gradients and intuitive navigation.',
    imageUrl: 'https://example.com/image.jpg',
    authorName: 'John Designer',
    authorUrl: 'https://dribbble.com/johndesigner',
    likes: 150,
    views: 2500,
    comments: 12,
    aspectRatio: '1:1' as const,
    tags: ['ui', 'dashboard', 'modern', 'clean'],
    createdAt: new Date(),
    ingestedAt: new Date()
  };

  try {
    console.log('📝 Generating caption for test design shot...');
    console.log(`Title: ${testDesignShot.title}`);
    console.log(`Designer: ${testDesignShot.authorName}`);
    console.log(`Tags: ${testDesignShot.tags.join(', ')}\n`);

    const result = await aiCaptionService.generateCaption(testDesignShot);

    console.log('✅ Caption generated successfully!\n');
    console.log('📄 Generated Caption:');
    console.log('─'.repeat(50));
    console.log(result.caption);
    console.log('─'.repeat(50));
    
    console.log(`\n🏷️  Hashtags (${result.hashtags.length}):`);
    console.log(result.hashtags.map(tag => `#${tag}`).join(' '));
    
    console.log(`\n👤 Designer Attribution:`);
    console.log(result.designerAttribution);

    console.log('\n🎉 DeepSeek integration test successful!');

  } catch (error) {
    console.error('❌ DeepSeek test failed:', error);
    process.exit(1);
  }
}

testDeepSeek().catch(console.error);