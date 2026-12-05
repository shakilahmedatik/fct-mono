"use client";

import { createApiClient } from "@repo/api-client";
import { hasPermission } from "@repo/shared-types/permissions";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Select,
  SelectOption,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@repo/ui";
import { Eye, Inbox, Mail, RefreshCw, Search, Trash2, Users } from "lucide-react";
import * as React from "react";
import { useProfile } from "../../../lib/use-profile";

interface ContactLeadRow {
  id: string;
  name: string;
  email: string;
  subject: string | null;
  message: string;
  createdAt: string;
}

interface SubscriberRow {
  id: string;
  email: string;
  status: string;
  subscribedAt: string;
  lastEmailedAt: string | null;
}

const PAGE_SIZE = 50;

function parseSubject(raw: string | null): { category: string | null; text: string } {
  if (!raw) return { category: null, text: "General Inquiry" };
  const match = raw.match(/^\[([^\]]+)\]\s*(.*)$/);
  if (match) {
    return { category: match[1] ?? null, text: match[2] || "Inquiry" };
  }
  return { category: null, text: raw };
}

export default function AdminLeadsPage() {
  const { profile } = useProfile();
  const canDelete = hasPermission(profile?.role, { user: ["ban"] });

  // Contact leads state
  const [contacts, setContacts] = React.useState<ContactLeadRow[]>([]);
  const [contactsTotal, setContactsTotal] = React.useState<number>(0);
  const [contactsLoading, setContactsLoading] = React.useState(true);
  const [contactsError, setContactsError] = React.useState<string | null>(null);
  const [contactSearch, setContactSearch] = React.useState("");
  const [selectedLead, setSelectedLead] = React.useState<ContactLeadRow | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = React.useState<{
    type: "success" | "destructive";
    text: string;
  } | null>(null);

  // Newsletter subscribers state
  const [subscribers, setSubscribers] = React.useState<SubscriberRow[]>([]);
  const [subscribersTotal, setSubscribersTotal] = React.useState<number>(0);
  const [subscribersLoading, setSubscribersLoading] = React.useState(true);
  const [subscribersError, setSubscribersError] = React.useState<string | null>(null);
  const [subscriberSearch, setSubscriberSearch] = React.useState("");
  const [subscriberStatus, setSubscriberStatus] = React.useState("all");

  const loadContacts = React.useCallback(async () => {
    setContactsLoading(true);
    setContactsError(null);
    try {
      const client = createApiClient();
      const query: { limit: number; offset: number; q?: string } = { limit: PAGE_SIZE, offset: 0 };
      if (contactSearch.trim()) query.q = contactSearch.trim();
      const res = await client.admin.contacts.$get({ query });
      if (!res.ok) {
        setContactsError(`Contact inquiries could not be loaded (HTTP ${res.status}).`);
        return;
      }
      const data = await res.json();
      setContacts(Array.isArray(data.contacts) ? (data.contacts as ContactLeadRow[]) : []);
      setContactsTotal(typeof data.total === "number" ? data.total : 0);
    } catch {
      setContactsError("Could not reach the API to load contact inquiries.");
    } finally {
      setContactsLoading(false);
    }
  }, [contactSearch]);

  const loadSubscribers = React.useCallback(async () => {
    setSubscribersLoading(true);
    setSubscribersError(null);
    try {
      const client = createApiClient();
      const query: {
        limit: number;
        offset: number;
        q?: string;
        status?: "active" | "unsubscribed";
      } = { limit: PAGE_SIZE, offset: 0 };
      if (subscriberSearch.trim()) query.q = subscriberSearch.trim();
      if (subscriberStatus === "active" || subscriberStatus === "unsubscribed") {
        query.status = subscriberStatus;
      }
      const res = await client.admin.subscribers.$get({ query });
      if (!res.ok) {
        setSubscribersError(`Newsletter subscribers could not be loaded (HTTP ${res.status}).`);
        return;
      }
      const data = await res.json();
      setSubscribers(Array.isArray(data.subscribers) ? (data.subscribers as SubscriberRow[]) : []);
      setSubscribersTotal(typeof data.total === "number" ? data.total : 0);
    } catch {
      setSubscribersError("Could not reach the API to load newsletter subscribers.");
    } finally {
      setSubscribersLoading(false);
    }
  }, [subscriberSearch, subscriberStatus]);

  React.useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  React.useEffect(() => {
    void loadSubscribers();
  }, [loadSubscribers]);

  const handleDeleteContact = async (id: string) => {
    if (!canDelete) return;
    setDeletingId(id);
    setActionFeedback(null);
    try {
      const client = createApiClient();
      const res = await client.admin.contacts[":id"].$delete({ param: { id } });
      if (!res.ok) {
        setActionFeedback({
          type: "destructive",
          text: `Failed to delete inquiry (HTTP ${res.status}).`,
        });
        return;
      }
      setContacts((prev) => prev.filter((item) => item.id !== id));
      setContactsTotal((prev) => Math.max(0, prev - 1));
      if (selectedLead?.id === id) {
        setSelectedLead(null);
      }
      setActionFeedback({ type: "success", text: "Contact inquiry deleted." });
    } catch {
      setActionFeedback({
        type: "destructive",
        text: "Could not reach the server to delete the inquiry.",
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-8 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
            Leads &amp; Inbox
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Review inquiries from firstcup.tech/contact and manage newsletter subscriber signups.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="gap-1.5">
            <Inbox className="h-3.5 w-3.5 text-accent" />
            <span>{contactsTotal} Inquiries</span>
          </Badge>
          <Badge variant="secondary" className="gap-1.5">
            <Users className="h-3.5 w-3.5" />
            <span>{subscribersTotal} Subscribers</span>
          </Badge>
        </div>
      </div>

      {actionFeedback && (
        <Alert
          variant={actionFeedback.type === "success" ? "success" : "destructive"}
          role="status"
        >
          <AlertDescription>{actionFeedback.text}</AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="contacts" className="space-y-4">
        <TabsList className="bg-muted/60 p-1 w-full sm:w-auto max-w-full overflow-x-auto justify-start">
          <TabsTrigger value="contacts" className="gap-2 text-xs font-semibold">
            <Inbox className="h-3.5 w-3.5 text-accent" />
            <span>Contact Inquiries ({contactsTotal})</span>
          </TabsTrigger>
          <TabsTrigger value="subscribers" className="gap-2 text-xs font-semibold">
            <Mail className="h-3.5 w-3.5" />
            <span>Newsletter Subscribers ({subscribersTotal})</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="contacts" className="space-y-4">
          <Card className="border-border/80 bg-card shadow-xs">
            <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1">
                <Input
                  type="search"
                  placeholder="Search inquiries by name, email, subject, or message..."
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  leftIcon={<Search className="h-4 w-4" />}
                  aria-label="Search contact inquiries"
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadContacts()}
                disabled={contactsLoading}
                className="gap-1.5 cursor-pointer self-start sm:self-auto"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${contactsLoading ? "animate-spin" : ""}`} />
                <span>Sync</span>
              </Button>
            </CardContent>
          </Card>

          {contactsError && (
            <Card className="border-destructive/40 bg-destructive/5 p-4">
              <p className="text-sm text-destructive" role="alert">
                {contactsError}
              </p>
            </Card>
          )}

          <Card className="border-border/80 bg-card shadow-xs overflow-hidden">
            {contactsLoading && contacts.length === 0 ? (
              <div className="p-6 space-y-3">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : contacts.length === 0 ? (
              <div className="py-12">
                <EmptyState
                  icon={<Inbox className="h-8 w-8 text-muted-foreground" />}
                  title="No Contact Inquiries Yet"
                  description="Messages submitted through firstcup.tech/contact will appear here."
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sender</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Message</TableHead>
                    <TableHead>Received</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {contacts.map((lead) => {
                    const parsed = parseSubject(lead.subject);
                    return (
                      <TableRow key={lead.id}>
                        <TableCell>
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-foreground truncate">
                              {lead.name}
                            </div>
                            <a
                              href={`mailto:${lead.email}`}
                              className="text-xs text-accent hover:underline truncate block"
                            >
                              {lead.email}
                            </a>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {parsed.category && (
                              <Badge variant="outline" className="text-[10px]">
                                {parsed.category}
                              </Badge>
                            )}
                            <span className="text-xs font-medium text-foreground">
                              {parsed.text}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="max-w-xs">
                          <p className="text-xs text-muted-foreground line-clamp-2">
                            {lead.message}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {new Date(lead.createdAt).toLocaleString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedLead(lead)}
                              className="gap-1 text-xs cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>View</span>
                            </Button>
                            {canDelete && (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={deletingId === lead.id}
                                onClick={() => void handleDeleteContact(lead.id)}
                                className="text-destructive hover:text-destructive hover:bg-destructive/10 cursor-pointer px-2"
                                aria-label={`Delete message from ${lead.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="subscribers" className="space-y-4">
          <Card className="border-border/80 bg-card shadow-xs">
            <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1">
                <Input
                  type="search"
                  placeholder="Search newsletter subscribers by email..."
                  value={subscriberSearch}
                  onChange={(e) => setSubscriberSearch(e.target.value)}
                  leftIcon={<Search className="h-4 w-4" />}
                  aria-label="Search newsletter subscribers"
                />
              </div>
              <div className="w-full sm:w-44">
                <Select
                  value={subscriberStatus}
                  onChange={(e) => setSubscriberStatus(e.target.value)}
                  aria-label="Filter subscribers by status"
                >
                  <SelectOption value="all">All Statuses</SelectOption>
                  <SelectOption value="active">Active</SelectOption>
                  <SelectOption value="unsubscribed">Unsubscribed</SelectOption>
                </Select>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadSubscribers()}
                disabled={subscribersLoading}
                className="gap-1.5 cursor-pointer self-start sm:self-auto"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${subscribersLoading ? "animate-spin" : ""}`} />
                <span>Sync</span>
              </Button>
            </CardContent>
          </Card>

          {subscribersError && (
            <Card className="border-destructive/40 bg-destructive/5 p-4">
              <p className="text-sm text-destructive" role="alert">
                {subscribersError}
              </p>
            </Card>
          )}

          <Card className="border-border/80 bg-card shadow-xs overflow-hidden">
            {subscribersLoading && subscribers.length === 0 ? (
              <div className="p-6 space-y-3">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : subscribers.length === 0 ? (
              <div className="py-12">
                <EmptyState
                  icon={<Mail className="h-8 w-8 text-muted-foreground" />}
                  title="No Subscribers Match"
                  description="Newsletter signups from firstcup.tech will appear here."
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Email</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Subscribed</TableHead>
                    <TableHead>Last Emailed</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {subscribers.map((sub) => (
                    <TableRow key={sub.id}>
                      <TableCell className="font-medium text-sm text-foreground">
                        {sub.email}
                      </TableCell>
                      <TableCell>
                        <Badge variant={sub.status === "active" ? "success" : "secondary"}>
                          {sub.status === "active" ? "Active" : "Unsubscribed"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {new Date(sub.subscribedAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {sub.lastEmailedAt
                          ? new Date(sub.lastEmailedAt).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })
                          : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      {/* Contact Inquiry Detail Dialog */}
      <Dialog open={Boolean(selectedLead)} onOpenChange={(open) => !open && setSelectedLead(null)}>
        <DialogContent className="max-w-lg">
          {selectedLead && (
            <>
              <DialogHeader>
                <DialogTitle>{parseSubject(selectedLead.subject).text}</DialogTitle>
                <DialogDescription>
                  From {selectedLead.name} ({selectedLead.email}) &middot;{" "}
                  {new Date(selectedLead.createdAt).toLocaleString("en-US")}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 my-2">
                {parseSubject(selectedLead.subject).category && (
                  <Badge variant="outline">{parseSubject(selectedLead.subject).category}</Badge>
                )}
                <div className="rounded-xl border border-border/60 bg-muted/20 p-4 text-sm text-foreground whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto">
                  {selectedLead.message}
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-2">
                {canDelete && (
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={deletingId === selectedLead.id}
                    onClick={() => void handleDeleteContact(selectedLead.id)}
                    className="gap-1.5 cursor-pointer text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </Button>
                )}
                <a
                  href={`mailto:${selectedLead.email}?subject=${encodeURIComponent(`Re: ${parseSubject(selectedLead.subject).text}`)}`}
                  className={buttonVariants({
                    variant: "primary",
                    size: "sm",
                    className: "gap-1.5 text-xs",
                  })}
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>Reply via Email</span>
                </a>
                <DialogClose
                  className={buttonVariants({
                    variant: "outline",
                    size: "sm",
                    className: "cursor-pointer text-xs",
                  })}
                >
                  Close
                </DialogClose>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
