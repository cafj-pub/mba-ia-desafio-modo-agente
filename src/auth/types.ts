export type Role = 'participant' | 'organizer';

export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
};
