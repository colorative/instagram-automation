-- Create extension for UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Create design_shots table
CREATE TABLE design_shots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dribbble_id INTEGER UNIQUE NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  image_url VARCHAR(500) NOT NULL,
  author_name VARCHAR(100) NOT NULL,
  author_url VARCHAR(500) NOT NULL,
  likes INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  aspect_ratio VARCHAR(10) NOT NULL CHECK (aspect_ratio IN ('1:1', '4:5')),
  tags JSONB DEFAULT '[]',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL,
  ingested_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for design_shots
CREATE INDEX idx_design_shots_dribbble_id ON design_shots(dribbble_id);
CREATE INDEX idx_design_shots_created_at ON design_shots(created_at);
CREATE INDEX idx_design_shots_likes ON design_shots(likes);
CREATE INDEX idx_design_shots_aspect_ratio ON design_shots(aspect_ratio);

-- Create post_items table
CREATE TABLE post_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  design_shot_id UUID NOT NULL REFERENCES design_shots(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'pending_review', 'scheduled', 'posted', 'failed', 'rejected')
  ),
  score DECIMAL(10,2) NOT NULL,
  caption TEXT NOT NULL,
  hashtags JSONB DEFAULT '[]',
  local_image_path VARCHAR(500),
  scheduled_at TIMESTAMP WITH TIME ZONE,
  published_at TIMESTAMP WITH TIME ZONE,
  instagram_post_id VARCHAR(100),
  error_message TEXT,
  retry_count INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for post_items
CREATE INDEX idx_post_items_design_shot_id ON post_items(design_shot_id);
CREATE INDEX idx_post_items_status ON post_items(status);
CREATE INDEX idx_post_items_scheduled_at ON post_items(scheduled_at);
CREATE INDEX idx_post_items_score ON post_items(score DESC);
CREATE INDEX idx_post_items_created_at ON post_items(created_at);

-- Create system_settings table
CREATE TABLE system_settings (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index for system_settings
CREATE INDEX idx_system_settings_updated_at ON system_settings(updated_at);

-- Create trigger to update updated_at column
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply trigger to post_items table
CREATE TRIGGER update_post_items_updated_at 
  BEFORE UPDATE ON post_items 
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Apply trigger to system_settings table
CREATE TRIGGER update_system_settings_updated_at 
  BEFORE UPDATE ON system_settings 
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();