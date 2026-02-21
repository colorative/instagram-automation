#!/usr/bin/env tsx

import { config as dotenvConfig } from 'dotenv';

// Load environment variables first
dotenvConfig();

console.log('Environment variables:');
console.log('GEMINI_API_KEY:', process.env.GEMINI_API_KEY ? 'SET' : 'NOT SET');
console.log('OPENAI_API_KEY:', process.env.OPENAI_API_KEY ? 'SET' : 'NOT SET');

import { config } from '../src/config';

console.log('\nConfig values:');
console.log('Gemini API Key:', config.apis.gemini.apiKey ? `SET (${config.apis.gemini.apiKey.substring(0, 10)}...)` : 'NOT SET');
console.log('OpenAI API Key:', config.apis.openai.apiKey ? `SET (${config.apis.openai.apiKey.substring(0, 10)}...)` : 'NOT SET');
console.log('Gemini Model:', config.apis.gemini.model);