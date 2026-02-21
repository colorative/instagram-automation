import { dribbbleClient } from '../services/dribbble-client';
import { contentFilter } from '../services/content-filter';
import { DribbbleApiResponse } from '../types';

// This test verifies the Dribbble integration works correctly
// It uses mocked responses but tests the actual integration flow
describe('Dribbble Integration Verification', () => {
  // Mock fetch globally for this test suite
  const mockFetch = jest.fn();
  global.fetch = mockFetch;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('should handle successful Dribbble API response', async () => {
    const mockApiResponse: DribbbleApiResponse[] = [
      {
        id: 12345,
        title: 'Beautiful UI Design',
        description: 'A stunning user interface design',
        images: {
          hidpi: 'https://cdn.dribbble.com/users/123/shots/12345/media/image.jpg',
          normal: 'https://cdn.dribbble.com/users/123/shots/12345/media/image_1x.jpg',
        },
        user: {
          name: 'John Designer',
          html_url: 'https://dribbble.com/johndesigner',
        },
        likes_count: 250,
        views_count: 1500,
        comments_count: 15,
        created_at: new Date().toISOString(),
        tags: ['ui', 'design', 'mobile'],
      },
    ];

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mockApiResponse,
    });

    const shots = await dribbbleClient.getTrendingShots(1, 100);

    expect(shots).toHaveLength(1);
    expect(shots[0]?.title).toBe('Beautiful UI Design');
    expect(shots[0]?.user.name).toBe('John Designer');
    expect(shots[0]?.likes_count).toBe(250);
    
    // Verify the API was called with correct parameters
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/shots?sort=recent&timeframe=day&page=1&per_page=100'),
      expect.objectContaining({
        headers: expect.objectContaining({
          'Authorization': expect.stringContaining('Bearer'),
          'Content-Type': 'application/json',
        }),
      })
    );
  });

  test('should handle API errors gracefully', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      text: async () => 'Rate limit exceeded',
    });

    await expect(dribbbleClient.getTrendingShots()).rejects.toThrow('Request failed after 3 attempts');
  });

  test('should process fetched shots through content filter', async () => {
    const mockApiResponse: DribbbleApiResponse[] = [
      {
        id: 11111,
        title: 'High Engagement Design',
        description: 'Popular design',
        images: {
          hidpi: 'https://example.com/high.jpg',
          normal: 'https://example.com/high_1x.jpg',
        },
        user: {
          name: 'Popular Designer',
          html_url: 'https://dribbble.com/popular',
        },
        likes_count: 500,
        views_count: 3000,
        comments_count: 50,
        created_at: new Date().toISOString(),
        tags: ['popular', 'trending'],
      },
      {
        id: 22222,
        title: 'Low Engagement Design',
        description: 'Less popular design',
        images: {
          hidpi: 'https://example.com/low.jpg',
          normal: 'https://example.com/low_1x.jpg',
        },
        user: {
          name: 'New Designer',
          html_url: 'https://dribbble.com/newbie',
        },
        likes_count: 50,
        views_count: 200,
        comments_count: 2,
        created_at: new Date().toISOString(),
        tags: ['new'],
      },
    ];

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mockApiResponse,
    });

    // Fetch shots from Dribbble
    const shots = await dribbbleClient.getTrendingShots();
    expect(shots).toHaveLength(2);

    // Process through content filter
    const processedShots = contentFilter.processApiResponses(shots, {
      dateHours: 24,
      engagementThreshold: 100, // This should filter out the low engagement shot
      aspectRatios: ['1:1', '4:5'],
    }, 10);

    // Should only have the high engagement shot
    expect(processedShots).toHaveLength(1);
    expect(processedShots[0]?.title).toBe('High Engagement Design');
    expect(processedShots[0]?.authorName).toBe('Popular Designer');
    expect(processedShots[0]?.score).toBeGreaterThan(0);
  });

  test('should preserve designer attribution throughout pipeline', async () => {
    const mockApiResponse: DribbbleApiResponse[] = [
      {
        id: 33333,
        title: 'Attribution Test Design',
        description: 'Testing attribution preservation',
        images: {
          hidpi: 'https://example.com/attribution.jpg',
          normal: 'https://example.com/attribution_1x.jpg',
        },
        user: {
          name: 'Attribution Designer',
          html_url: 'https://dribbble.com/attribution',
        },
        likes_count: 200,
        views_count: 1000,
        comments_count: 20,
        created_at: new Date().toISOString(),
        tags: ['attribution', 'test'],
      },
    ];

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mockApiResponse,
    });

    const shots = await dribbbleClient.getTrendingShots();
    const processedShots = contentFilter.processApiResponses(shots, {
      dateHours: 24,
      engagementThreshold: 100,
      aspectRatios: ['1:1', '4:5'],
    }, 10);

    // Verify attribution is preserved
    expect(processedShots[0]?.authorName).toBe('Attribution Designer');
    expect(processedShots[0]?.authorUrl).toBe('https://dribbble.com/attribution');
    
    // Verify these fields are never null or empty
    expect(processedShots[0]?.authorName).toBeTruthy();
    expect(processedShots[0]?.authorUrl).toBeTruthy();
  });

  test('should handle network timeouts and retries', async () => {
    // First call fails with network error
    mockFetch.mockRejectedValueOnce(new Error('Network timeout'));
    
    // Second call succeeds
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => [],
    });

    const shots = await dribbbleClient.getTrendingShots();
    
    expect(shots).toEqual([]);
    expect(mockFetch).toHaveBeenCalledTimes(2); // Initial call + 1 retry
  });
});