export type ChatUser = {
  id: string;
  email: string;
  avatarUrl: string | null;
};

export type ChatProfile = {
  full_name: string;
  date_of_birth: string;
  time_of_birth: string | null;
  place_of_birth: string;
};

export type Conversation = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

export type Attachment = {
  url: string;
  type: "image";
  name?: string;
  mime?: string;
  size?: number;
};

export type Message = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  attachments?: Attachment[];
  pending?: boolean;
};
