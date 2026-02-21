import dotenv from 'dotenv';
import { aiCaptionService } from '../src/services/ai-caption-service';
import { DesignShot } from '../src/types';

dotenv.config();

async function testCaptionGeneration() {
  console.log('Testing caption generation with original descriptions...\n');

  // Mock design shot data
  const mockDesignShot: DesignShot = {
    id: 'test-123',
    dribbbleId: 123456,
    title: 'Modern UI Design for Mobile App',
    description: 'A clean and minimal mobile app interface design featuring smooth animations and intuitive navigation. Perfect for productivity apps.',
    imageUrl: 'https://example.com/image.jpg',
    authorName: 'John Designer',
    authorUrl: 'https://dribbble.com/johndesigner',
    likes: 250,
    views: 1500,
    comments: 15,
    aspectRatio: '1:1' as const,
    tags: ['mobile', 'ui', 'app', 'minimal', 'productivity', 'interface'],
    createdAt: new Date(),
    ingestedAt: new Date()
  };

  try {
    console.log('Design Shot Info:');
    console.log(`- Title: ${mockDesignShot.title}`);
    console.log(`- Author: ${mockDesignShot.authorName}`);
    console.log(`- Tags: ${mockDesignShot.tags.join(', ')}`);
    console.log('\nGenerating caption...\n');

    const result = await aiCaptionService.generateCaption(mockDesignShot, {
      includeHashtags: true,
      maxHashtags: 15,
      tone: 'creative'
    });

    console.log('✅ Caption generated successfully!\n');
    console.log('Caption:');
    console.log('---');
    console.log(result.caption);
    console.log('---\n');
    console.log(`Hashtags (${result.hashtags.length}):`);
    console.log(result.hashtags.map(tag => `#${tag}`).join(' '));
    console.log('\n✨ No AI credits used!');

  } catch (error) {
    console.error('❌ Error generating caption:', error);
    process.exit(1);
  }
}

testCaptionGeneration();
