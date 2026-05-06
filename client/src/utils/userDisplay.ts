import { User } from "../types";

const trimTokenEdges = (value: string) => value.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, "");

const capitalizeWord = (value: string) => {
  const trimmed = trimTokenEdges(value.trim());
  if (!trimmed) return "";
  return `${trimmed[0].toUpperCase()}${trimmed.slice(1).toLowerCase()}`;
};

const firstNameFromUserName = (name?: string | null) => {
  const firstToken = (name ?? "")
    .trim()
    .split(/\s+/)
    .find((token) => token.length > 0);

  return firstToken ? capitalizeWord(firstToken) : "";
};

const firstNameFromEmail = (email?: string | null) => {
  const localPart = (email ?? "").trim().split("@")[0] ?? "";
  if (!localPart) return "";
  const firstToken = localPart.split(/[._-]+/).find((token) => token.length > 0) ?? localPart;
  return capitalizeWord(firstToken);
};

export function getSignedInFirstName(user?: Pick<User, "name" | "email"> | null) {
  const fromName = firstNameFromUserName(user?.name);
  if (fromName) return fromName;

  const fromEmail = firstNameFromEmail(user?.email);
  if (fromEmail) return fromEmail;

  return "User";
}
