-- A dormant prospect is not an expired former client.
ALTER TYPE "LeadStage" ADD VALUE IF NOT EXISTS 'DORMANT';
