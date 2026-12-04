import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create Account",
  description: "Create a free First Cup Tech account for daily engineering and audio briefings.",
};

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
