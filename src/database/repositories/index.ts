export { BaseRepository } from './base';
export { DesignShotRepository } from './design-shot.repository';
export { PostItemRepository } from './post-item.repository';
export { SystemConfigRepository } from './system-config.repository';

// Import classes for instances
import { DesignShotRepository } from './design-shot.repository';
import { PostItemRepository } from './post-item.repository';
import { SystemConfigRepository } from './system-config.repository';

// Repository instances for dependency injection
export const designShotRepository = new DesignShotRepository();
export const postItemRepository = new PostItemRepository();
export const systemConfigRepository = new SystemConfigRepository();