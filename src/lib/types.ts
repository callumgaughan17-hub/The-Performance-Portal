export type Role = "coach" | "pupil";
export type PupilTier = "free" | "paid";

export interface Profile {
  id: string; // = auth.users.id
  email: string;
  full_name: string | null;
  role: Role;
  is_founder: boolean; // coaches only; founders are free forever
  coach_id: string | null; // pupils: the coach they belong to
  pupil_tier: PupilTier; // pupils only
  invite_code: string | null; // coaches: their pupil invite code
  created_at: string;
}

export interface Invite {
  code: string;
  coach_id: string;
  coach_name: string;
  max_uses: number | null;
  uses: number;
  expires_at: string | null;
  created_at: string;
}
