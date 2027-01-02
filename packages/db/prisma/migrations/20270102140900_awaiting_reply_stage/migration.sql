-- Add the outreach stage without updating existing leads.
ALTER TYPE "LeadStage" ADD VALUE IF NOT EXISTS 'AWAITING_REPLY' AFTER 'YET_TO_CALL';
