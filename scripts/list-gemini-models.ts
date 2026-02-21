#!/usr/bin/env tsx

import { config as dotenvConfig } from 'dotenv';
import { GoogleGenerativeAI } from '@google/generative-ai';

// Load environment variables first
dotenvConfig();

async function listModels() {
  console.log('🔍 Listing available Gemini models...\n');

  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);

  try {
    const models = await genAI.listModels();
    
    console.log('Available models:');
    console.log('─'.repeat(50));
    
    for (const model of models) {
      console.log(`Name: ${model.name}`);
      console.log(`Display Name: ${model.displayName}`);
      console.log(`Description: ${model.description}`);
      console.log(`Supported Methods: ${model.supportedGenerationMethods?.join(', ')}`);
      console.log('─'.repeat(50));
    }
    
  } catch (error) {
    console.error('❌ Failed to list models:', error);
    process.exit(1);
  }
}

listModels().catch(console.error);