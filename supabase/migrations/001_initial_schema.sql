-- Instagram Automation System - Initial Schema for Supabase
-- This migration creates the core tables for the Instagram automation system

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Enable Row Level Security
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Design Shots Table
CREATE TABLE IF NOT EXISTS design_shots (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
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
  tags JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL,
  ingested_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes for design_shots
CREATE INDEX IF NOT EXISTS idx_design_shots_dribbble_id ON design_shots(dribbble_id);
CREATE INDEX IF NOT EXISTS idx_design_shots_created_at ON design_shots(created_at);
CREATE INDEX IF NOT EXISTS idx_design_shots_likes ON design_shots(likes);
CREATE INDEX IF NOT EXISTS idx_design_shots_aspect_ratio ON design_shots(aspect_ratio);
CREATE INDEX IF NOT EXISTS idx_design_shots_tags ON design_shots USING GIN(tags);

-- Post Items Table
CREATE TABLE IF NOT EXISTS post_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  design_shot_id UUID NOT NULL REFERENCES design_shots(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'pending_review', 'scheduled', 'posted', 'failed', 'rejected')
  ),
  score DECIMAL(10,2) NOT NULL,
  caption TEXT NOT NULL,
  hashtags JSONB DEFAULT '[]'::jsonb,
  local_image_path VARCHAR(500),
  scheduled_at TIMESTAMP WITH TIME ZONE,
  published_at TIMESTAMP WITH TIME ZONE,
  instagram_post_id VARCHAR(100),
  error_message TEXT,
  retry_count INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes for post_items
CREATE INDEX IF NOT EXISTS idx_post_items_design_shot_id ON post_items(design_shot_id);
CREATE INDEX IF NOT EXISTS idx_post_items_status ON post_items(status);
CREATE INDEX IF NOT EXISTS idx_post_items_scheduled_at ON post_items(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_post_items_created_at ON post_items(created_at);
CREATE INDEX IF NOT EXISTS idx_post_items_score ON post_items(score);

-- System Settings Table
CREATE TABLE IF NOT EXISTS system_settings (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

-- Trigger for post_items updated_at
CREATE TRIGGER update_post_items_updated_at 
  BEFORE UPDATE ON post_items 
  FOR EACH ROW 
  EXECUTE FUNCTION update_updated_at_column();

-- Trigger for system_settings updated_at
CREATE TRIGGER update_system_settings_updated_at 
  BEFORE UPDATE ON system_settings 
  FOR EACH ROW 
  EXECUTE FUNCTION update_updated_at_column();

-- Row Level Security Policies
-- Enable RLS on all tables
ALTER TABLE design_shots ENABLE ROW LEVEL SECURITY;
ALTER TABLE post_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;

-- Policies for authenticated users (service role)
CREATE POLICY "Service role can manage design_shots" ON design_shots
  FOR ALL USING (auth.role() = 'service_role');

CREATE POLICY "Service role can manage post_items" ON post_items
  FOR ALL USING (auth.role() = 'service_role');

CREATE POLICY "Service role can manage system_settings" ON system_settings
  FOR ALL USING (auth.role() = 'service_role');

-- Policies for authenticated application users
CREATE POLICY "Authenticated users can read design_shots" ON design_shots
  FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can read post_items" ON post_items
  FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can read system_settings" ON system_settings
  FOR SELECT USING (auth.role() = 'authenticated');

-- Insert default system settings
INSERT INTO system_settings (key, value) VALUES
  ('automation_mode', '"review"'::jsonb),
  ('likes_threshold', '100'::jsonb),
  ('max_shots_per_day', '10'::jsonb),
  ('max_posts_per_day', '5'::jsonb),
  ('min_spacing_hours', '4'::jsonb),
  ('posting_windows', '[{"start": 9, "end": 17}]'::jsonb),
  ('retention_days', '30'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Create a view for post analytics
CREATE OR REPLACE VIEW post_analytics AS
SELECT 
  DATE_TRUNC('day', created_at) as date,
  status,
  COUNT(*) as count,
  AVG(score) as avg_score,
  SUM(CASE WHEN status = 'posted' THEN 1 ELSE 0 END) as posted_count,
  SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed_count
FROM post_items
GROUP BY DATE_TRUNC('day', created_at), status
ORDER BY date DESC, status;

-- Grant permissions on the view
GRANT SELECT ON post_analytics TO authenticated;
GRANT SELECT ON post_analytics TO service_role;