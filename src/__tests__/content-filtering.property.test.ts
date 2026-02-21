import * as fc from 'fast-check';
import { ContentFilter } from '../services/content-filter';
import { DesignShot, FilterCriteria, ScoringWeights } from '../types';
import { propertyTestConfig } from '../test/helpers';

// Custom design shot arbitrary with proper type constraints
const designShotArbitrary = fc.record({
  id: fc.uuid(),
  dribbbleId: fc.integer({ min: 1, max: 999999 }),
  title: fc.string({ minLength: 1, maxLength: 255 }),
  description: fc.oneof(fc.string({ maxLength: 1000 }), fc.constant(null)),
  imageUrl: fc.webUrl(),
  authorName: fc.string({ minLength: 1, maxLength: 100 }),
  authorUrl: fc.webUrl(),
  likes: fc.integer({ min: 0, max: 10000 }),
  views: fc.integer({ min: 0, max: 100000 }),
  comments: fc.integer({ min: 0, max: 1000 }),
  createdAt: fc.date(),
  aspectRatio: fc.constantFrom('1:1' as const, '4:5' as const),
  tags: fc.array(fc.string({ minLength: 1, maxLength: 20 }), { maxLength: 10 }),
});

// Mock logger to avoid console output during tests
jest.mock('../utils/logger', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

// Mock config
jest.mock('../config', () => ({
  config: {
    automation: {
      likesThreshold: 100,
      maxShotsPerDay: 10,
    },
  },
}));

describe('Content Filtering and Ranking Property Tests', () => {
  let contentFilter: ContentFilter;

  beforeEach(() => {
    contentFilter = new ContentFilter();
  });

  // Feature: instagram-automation, Property 1: Content Filtering Consistency
  describe('Property 1: Content Filtering Consistency', () => {
    test('Date filtering returns only shots within specified time window', () => {
      fc.assert(fc.property(
        fc.array(designShotArbitrary, { minLength: 1, maxLength: 50 }),
        fc.integer({ min: 1, max: 168 }), // 1 to 168 hours (1 week)
        (shots, hours) => {
          const cutoffTime = new Date(Date.now() - hours * 60 * 60 * 1000);
          const filtered = contentFilter.filterByDate(shots, hours);
          
          // Property: All filtered shots must be created after the cutoff time
          return filtered.every(shot => shot.createdAt >= cutoffTime);
        }
      ), propertyTestConfig);
    });

    test('Engagement filtering returns only shots above threshold', () => {
      fc.assert(fc.property(
        fc.array(designShotArbitrary, { minLength: 1, maxLength: 50 }),
        fc.integer({ min: 0, max: 1000 }),
        (shots, threshold) => {
          const filtered = contentFilter.filterByEngagement(shots, threshold);
          
          // Property: All filtered shots must have likes >= threshold
          return filtered.every(shot => shot.likes >= threshold);
        }
      ), propertyTestConfig);
    });

    test('Aspect ratio filtering returns only shots with allowed ratios', () => {
      fc.assert(fc.property(
        fc.array(designShotArbitrary, { minLength: 1, maxLength: 50 }),
        fc.subarray(['1:1', '4:5'] as const, { minLength: 1 }),
        (shots, allowedRatios) => {
          const filtered = contentFilter.filterByAspectRatio(shots, allowedRatios);
          
          // Property: All filtered shots must have aspect ratios in the allowed list
          return filtered.every(shot => allowedRatios.includes(shot.aspectRatio));
        }
      ), propertyTestConfig);
    });

    test('Combined filtering applies all criteria simultaneously', () => {
      fc.assert(fc.property(
        fc.array(designShotArbitrary, { minLength: 1, maxLength: 50 }),
        fc.integer({ min: 1, max: 48 }), // hours
        fc.integer({ min: 0, max: 500 }), // engagement threshold
        fc.subarray(['1:1', '4:5'] as const, { minLength: 1 }), // aspect ratios
        (shots, hours, threshold, allowedRatios) => {
          const cutoffTime = new Date(Date.now() - hours * 60 * 60 * 1000);
          
          // Apply filters sequentially
          let filtered = contentFilter.filterByDate(shots, hours);
          filtered = contentFilter.filterByEngagement(filtered, threshold);
          filtered = contentFilter.filterByAspectRatio(filtered, allowedRatios);
          
          // Property: All filtered shots must meet ALL criteria
          return filtered.every(shot => 
            shot.createdAt >= cutoffTime &&
            shot.likes >= threshold &&
            allowedRatios.includes(shot.aspectRatio)
          );
        }
      ), propertyTestConfig);
    });

    test('Filtering is idempotent', () => {
      fc.assert(fc.property(
        fc.array(designShotArbitrary, { minLength: 1, maxLength: 30 }),
        fc.integer({ min: 1, max: 48 }),
        fc.integer({ min: 0, max: 500 }),
        (shots, hours, threshold) => {
          // Apply same filter twice
          const filtered1 = contentFilter.filterByDate(shots, hours);
          const filtered2 = contentFilter.filterByDate(filtered1, hours);
          
          const engagement1 = contentFilter.filterByEngagement(shots, threshold);
          const engagement2 = contentFilter.filterByEngagement(engagement1, threshold);
          
          // Property: Applying the same filter twice should yield identical results
          return (
            filtered1.length === filtered2.length &&
            filtered1.every((shot, index) => shot.id === filtered2[index]?.id) &&
            engagement1.length === engagement2.length &&
            engagement1.every((shot, index) => shot.id === engagement2[index]?.id)
          );
        }
      ), propertyTestConfig);
    });
  });

  // Feature: instagram-automation, Property 2: Score Calculation Determinism
  describe('Property 2: Score Calculation Determinism', () => {
    test('Score calculation is deterministic for identical inputs', () => {
      fc.assert(fc.property(
        designShotArbitrary,
        fc.record({
          likes: fc.float({ min: 0, max: 1, noNaN: true }),
          views: fc.float({ min: 0, max: 1, noNaN: true }),
          comments: fc.float({ min: 0, max: 1, noNaN: true }),
        }).filter(weights => 
          Math.abs(weights.likes + weights.views + weights.comments - 1.0) < 0.001
        ),
        (shot, weights) => {
          const score1 = contentFilter.calculateScore(shot, weights);
          const score2 = contentFilter.calculateScore(shot, weights);
          
          // Property: Identical inputs must produce identical scores
          return score1 === score2;
        }
      ), propertyTestConfig);
    });

    test('Score calculation follows correct formula', () => {
      fc.assert(fc.property(
        designShotArbitrary,
        (shot) => {
          const defaultWeights = { likes: 0.6, views: 0.3, comments: 0.1 };
          const calculatedScore = contentFilter.calculateScore(shot, defaultWeights);
          const expectedScore = Math.round(
            (shot.likes * 0.6 + shot.views * 0.3 + shot.comments * 0.1) * 100
          ) / 100;
          
          // Property: Score must equal the expected formula result
          return Math.abs(calculatedScore - expectedScore) < 0.01;
        }
      ), propertyTestConfig);
    });

    test('Score calculation with custom weights', () => {
      fc.assert(fc.property(
        designShotArbitrary,
        fc.record({
          likes: fc.float({ min: 0, max: 1, noNaN: true }),
          views: fc.float({ min: 0, max: 1, noNaN: true }),
          comments: fc.float({ min: 0, max: 1, noNaN: true }),
        }),
        (shot, weights) => {
          const calculatedScore = contentFilter.calculateScore(shot, weights);
          const expectedScore = Math.round(
            (shot.likes * weights.likes + 
             shot.views * weights.views + 
             shot.comments * weights.comments) * 100
          ) / 100;
          
          // Property: Score must match formula with custom weights
          return Math.abs(calculatedScore - expectedScore) < 0.01;
        }
      ), propertyTestConfig);
    });

    test('Score calculation handles edge cases', () => {
      fc.assert(fc.property(
        fc.record({
          likes: fc.constant(0),
          views: fc.constant(0),
          comments: fc.constant(0),
        }),
        (metrics) => {
          const baseShot = fc.sample(designShotArbitrary, 1)[0]!;
          const shot: DesignShot = {
            ...baseShot,
            likes: metrics.likes,
            views: metrics.views,
            comments: metrics.comments,
          };
          
          const score = contentFilter.calculateScore(shot);
          
          // Property: Zero engagement should result in zero score
          return score === 0;
        }
      ), propertyTestConfig);
    });

    test('Score calculation is monotonic with engagement increases', () => {
      fc.assert(fc.property(
        designShotArbitrary,
        fc.integer({ min: 1, max: 100 }),
        (shot, increment) => {
          const originalScore = contentFilter.calculateScore(shot);
          
          // Increase each metric and check score increases
          const shotWithMoreLikes = { ...shot, likes: shot.likes + increment };
          const shotWithMoreViews = { ...shot, views: shot.views + increment };
          const shotWithMoreComments = { ...shot, comments: shot.comments + increment };
          
          const likesScore = contentFilter.calculateScore(shotWithMoreLikes);
          const viewsScore = contentFilter.calculateScore(shotWithMoreViews);
          const commentsScore = contentFilter.calculateScore(shotWithMoreComments);
          
          // Property: Increasing any engagement metric should increase the score
          return (
            likesScore >= originalScore &&
            viewsScore >= originalScore &&
            commentsScore >= originalScore
          );
        }
      ), propertyTestConfig);
    });
  });

  // Feature: instagram-automation, Property 3: Selection and Ranking Consistency
  describe('Property 3: Selection and Ranking Consistency', () => {
    test('Ranking orders shots by score (highest first)', () => {
      fc.assert(fc.property(
        fc.array(designShotArbitrary, { minLength: 2, maxLength: 20 }),
        (shots) => {
          const scored = contentFilter.calculateScores(shots);
          const ranked = contentFilter.rankByScore(scored);
          
          // Property: Each shot should have score >= next shot's score
          for (let i = 0; i < ranked.length - 1; i++) {
            if (ranked[i]!.score < ranked[i + 1]!.score) {
              return false;
            }
          }
          return true;
        }
      ), propertyTestConfig);
    });

    test('Tiebreaker uses creation timestamp (newer first)', () => {
      fc.assert(fc.property(
        fc.array(
          fc.record({
            id: fc.uuid(),
            dribbbleId: fc.integer({ min: 1, max: 999999 }),
            title: fc.string({ minLength: 1, maxLength: 255 }),
            description: fc.oneof(fc.string({ maxLength: 1000 }), fc.constant(null)),
            imageUrl: fc.webUrl(),
            authorName: fc.string({ minLength: 1, maxLength: 100 }),
            authorUrl: fc.webUrl(),
            likes: fc.constant(100), // Same likes for tie
            views: fc.constant(1000), // Same views for tie
            comments: fc.constant(50), // Same comments for tie
            createdAt: fc.date(),
            aspectRatio: fc.constantFrom('1:1' as const, '4:5' as const),
            tags: fc.array(fc.string({ minLength: 1, maxLength: 20 }), { maxLength: 10 }),
          }),
          { minLength: 2, maxLength: 10 }
        ),
        (shots) => {
          const scored = contentFilter.calculateScores(shots);
          const ranked = contentFilter.rankByScore(scored);
          
          // Find shots with identical scores
          for (let i = 0; i < ranked.length - 1; i++) {
            const current = ranked[i]!;
            const next = ranked[i + 1]!;
            
            if (Math.abs(current.score - next.score) < 0.01) {
              // Property: For tied scores, newer shots should come first
              if (current.createdAt < next.createdAt) {
                return false;
              }
            }
          }
          return true;
        }
      ), propertyTestConfig);
    });

    test('Selection returns exactly N top shots when available', () => {
      fc.assert(fc.property(
        fc.array(designShotArbitrary, { minLength: 5, maxLength: 50 }),
        fc.integer({ min: 1, max: 10 }),
        (shots, count) => {
          const scored = contentFilter.calculateScores(shots);
          const ranked = contentFilter.rankByScore(scored);
          const selected = contentFilter.selectTopShots(ranked, count);
          
          const expectedCount = Math.min(count, shots.length);
          
          // Property: Should return exactly the requested count (or available count)
          return selected.length === expectedCount;
        }
      ), propertyTestConfig);
    });

    test('Selection returns highest scoring shots', () => {
      fc.assert(fc.property(
        fc.array(designShotArbitrary, { minLength: 5, maxLength: 30 }),
        fc.integer({ min: 1, max: 5 }),
        (shots, count) => {
          const scored = contentFilter.calculateScores(shots);
          const ranked = contentFilter.rankByScore(scored);
          const selected = contentFilter.selectTopShots(ranked, count);
          
          if (selected.length === 0) return true;
          
          // Property: All selected shots should have scores >= any unselected shot
          const minSelectedScore = Math.min(...selected.map(s => s.score));
          const unselected = ranked.slice(selected.length);
          const maxUnselectedScore = unselected.length > 0 
            ? Math.max(...unselected.map(s => s.score))
            : -Infinity;
          
          return minSelectedScore >= maxUnselectedScore;
        }
      ), propertyTestConfig);
    });

    test('Selection preserves ranking order', () => {
      fc.assert(fc.property(
        fc.array(designShotArbitrary, { minLength: 3, maxLength: 20 }),
        fc.integer({ min: 2, max: 10 }),
        (shots, count) => {
          const scored = contentFilter.calculateScores(shots);
          const ranked = contentFilter.rankByScore(scored);
          const selected = contentFilter.selectTopShots(ranked, count);
          
          // Property: Selected shots should maintain the same relative order as ranked
          for (let i = 0; i < selected.length - 1; i++) {
            const currentIndex = ranked.findIndex(s => s.id === selected[i]!.id);
            const nextIndex = ranked.findIndex(s => s.id === selected[i + 1]!.id);
            
            if (currentIndex >= nextIndex) {
              return false;
            }
          }
          return true;
        }
      ), propertyTestConfig);
    });

    test('Ranking is stable for identical inputs', () => {
      fc.assert(fc.property(
        fc.array(designShotArbitrary, { minLength: 2, maxLength: 15 }),
        (shots) => {
          const scored1 = contentFilter.calculateScores(shots);
          const ranked1 = contentFilter.rankByScore([...scored1]);
          
          const scored2 = contentFilter.calculateScores(shots);
          const ranked2 = contentFilter.rankByScore([...scored2]);
          
          // Property: Identical inputs should produce identical ranking
          return (
            ranked1.length === ranked2.length &&
            ranked1.every((shot, index) => shot.id === ranked2[index]?.id)
          );
        }
      ), propertyTestConfig);
    });
  });
});