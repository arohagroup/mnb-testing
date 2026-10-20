import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { ThumbsUp, ThumbsDown, Minus, Star, MessageSquare, ChevronDown, ChevronUp } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

const fetchFeedback = (params: Record<string, string>) => {
  const qs = new URLSearchParams(params).toString();
  return fetch(`${BASE}/api/crm/feedback?${qs}`).then(r => r.json());
};

const SENTIMENT_CONFIG: Record<string, { icon: React.ReactNode; color: string; bg: string }> = {
  Positive: { icon: <ThumbsUp className="h-4 w-4" />, color: "text-green-600", bg: "bg-green-50" },
  Neutral:  { icon: <Minus className="h-4 w-4" />,    color: "text-gray-500",  bg: "bg-gray-50"  },
  Negative: { icon: <ThumbsDown className="h-4 w-4" />, color: "text-red-500", bg: "bg-red-50"   },
};
const STATUS_COLOR: Record<string, string> = {
  New:      "bg-blue-100 text-blue-700",
  Reviewed: "bg-yellow-100 text-yellow-700",
  Resolved: "bg-green-100 text-green-700",
};
const PLATFORM_COLOR: Record<string, string> = {
  Google:    "bg-red-50 text-red-700",
  Talabat:   "bg-orange-50 text-orange-700",
  Jahez:     "bg-red-50 text-red-600",
  "In-Store":"bg-gray-50 text-gray-600",
};

function StarRow({ rating }: { rating: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1,2,3,4,5].map(i => (
        <Star key={i} className={`h-3.5 w-3.5 ${i <= rating ? "text-yellow-400 fill-yellow-400" : "text-gray-200 fill-gray-200"}`} />
      ))}
    </div>
  );
}

export default function CustomerFeedback() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [filters, setFilters] = useState({ sentiment:"all", status:"all", rating:"all", category:"all" });
  const [expanded, setExpanded] = useState<string|null>(null);
  const [respondOpen, setRespondOpen] = useState(false);
  const [selected, setSelected] = useState<any>(null);
  const [newStatus, setNewStatus] = useState("Reviewed");
  const [respondedBy, setRespondedBy] = useState("");
  const [response, setResponse] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["feedback", filters],
    queryFn: () => fetchFeedback(Object.fromEntries(Object.entries(filters).filter(([,v]) => v !== "all"))),
  });

  const respondMutation = useMutation({
    mutationFn: () => fetch(`${BASE}/api/crm/feedback/${selected.id}/status`, {
      method:"PATCH", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({ status: newStatus, respondedBy, response }),
    }).then(r => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["feedback"] });
      setRespondOpen(false); setResponse(""); setRespondedBy("");
      toast({ title:"Updated", description:"Feedback status updated." });
    },
  });

  const feedback: any[] = data?.feedback ?? [];
  const stats = data?.stats;
  const avgRating = Number(stats?.avg_rating ?? 0);

  const CATEGORIES = ["Food Quality","Service","Delivery","Ambiance","Value","General"];

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Customer Feedback</h1>
        <p className="text-sm text-gray-500">Monitor and respond to customer reviews across all channels</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card className="border-0 shadow-sm col-span-2 md:col-span-1">
          <CardContent className="p-4 text-center">
            <div className="flex justify-center mb-1">
              {[1,2,3,4,5].map(i => (
                <Star key={i} className={`h-5 w-5 ${i <= Math.round(avgRating) ? "text-yellow-400 fill-yellow-400" : "text-gray-200 fill-gray-200"}`} />
              ))}
            </div>
            <p className="text-3xl font-bold text-gray-900">{avgRating.toFixed(1)}</p>
            <p className="text-xs text-gray-500">Avg Rating</p>
          </CardContent>
        </Card>
        {[
          { label:"Positive", value:Number(stats?.positive ?? 0), color:"text-green-600", bg:"bg-green-50", icon:<ThumbsUp className="h-5 w-5 text-green-600" /> },
          { label:"Neutral",  value:Number(stats?.neutral ?? 0),  color:"text-gray-500",  bg:"bg-gray-50",  icon:<Minus className="h-5 w-5 text-gray-500" /> },
          { label:"Negative", value:Number(stats?.negative ?? 0), color:"text-red-500",   bg:"bg-red-50",   icon:<ThumbsDown className="h-5 w-5 text-red-500" /> },
          { label:"Unreviewed", value:Number(stats?.unreviewed ?? 0), color:"text-blue-600", bg:"bg-blue-50", icon:<MessageSquare className="h-5 w-5 text-blue-600" /> },
        ].map(kpi => (
          <Card key={kpi.label} className="border-0 shadow-sm">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`p-2 rounded-lg ${kpi.bg}`}>{kpi.icon}</div>
              <div><p className="text-xs text-gray-500">{kpi.label}</p><p className="text-xl font-bold text-gray-900">{kpi.value}</p></div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        {([
          { key:"sentiment", placeholder:"Sentiment", options:[["Positive"],["Neutral"],["Negative"]] },
          { key:"status",    placeholder:"Status",    options:[["New"],["Reviewed"],["Resolved"]] },
          { key:"rating",    placeholder:"Rating",    options:[["5","★★★★★"],["4","★★★★☆"],["3","★★★☆☆"],["2","★★☆☆☆"],["1","★☆☆☆☆"]] },
          { key:"category",  placeholder:"Category",  options:CATEGORIES.map(c => [c]) },
        ] as const).map(({ key, placeholder, options }) => (
          <Select key={key} value={filters[key]} onValueChange={v => setFilters(p => ({ ...p, [key]: v }))}>
            <SelectTrigger className="w-36 bg-white border-gray-200"><SelectValue placeholder={placeholder} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All {placeholder}s</SelectItem>
              {options.map(([val, label]) => <SelectItem key={val} value={val}>{label ?? val}</SelectItem>)}
            </SelectContent>
          </Select>
        ))}
      </div>

      {/* Feedback Cards */}
      {isLoading ? (
        <div className="flex justify-center py-12"><div className="animate-spin h-7 w-7 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
      ) : feedback.length === 0 ? (
        <div className="text-center text-gray-400 py-16">No feedback found for the selected filters.</div>
      ) : (
        <div className="space-y-3">
          {feedback.map((fb: any) => {
            const sent = SENTIMENT_CONFIG[fb.sentiment];
            const isExpanded = expanded === fb.id;
            return (
              <Card key={fb.id} className="border-0 shadow-sm hover:shadow-md transition-shadow overflow-hidden">
                <CardContent className="p-0">
                  {/* Top strip by sentiment */}
                  <div className={`h-1 ${fb.sentiment === "Positive" ? "bg-green-400" : fb.sentiment === "Negative" ? "bg-red-400" : "bg-gray-300"}`} />
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 flex-1 min-w-0">
                        {/* Sentiment icon */}
                        <div className={`p-2 rounded-lg flex-shrink-0 ${sent.bg} ${sent.color}`}>{sent.icon}</div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-semibold text-gray-800">{fb.customerName}</p>
                            <StarRow rating={fb.rating} />
                            <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${PLATFORM_COLOR[fb.platform] ?? "bg-gray-50 text-gray-600"}`}>{fb.platform}</span>
                            <span className="text-xs text-gray-400">{fb.branch}</span>
                            <span className="text-xs text-gray-300">·</span>
                            <span className="text-xs text-gray-400">{fb.category}</span>
                          </div>
                          <p className={`text-sm text-gray-600 mt-1 ${isExpanded ? "" : "line-clamp-2"}`}>{fb.comment}</p>
                          {fb.response && !isExpanded && (
                            <p className="text-xs text-blue-600 mt-1 italic line-clamp-1">↩ Response on record</p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLOR[fb.status] ?? "bg-gray-100 text-gray-600"}`}>{fb.status}</span>
                        <button onClick={() => setExpanded(isExpanded ? null : fb.id)} className="text-gray-400 hover:text-gray-600">
                          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-4 pt-4 border-t border-gray-100 space-y-3">
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs text-gray-500">
                          <div><span className="font-medium text-gray-600">Phone: </span>{fb.customerPhone || "—"}</div>
                          <div><span className="font-medium text-gray-600">Date: </span>{new Date(fb.createdAt).toLocaleDateString("en-BH",{day:"numeric",month:"short",year:"numeric"})}</div>
                          <div><span className="font-medium text-gray-600">Sentiment: </span><span className={sent.color}>{fb.sentiment}</span></div>
                          <div><span className="font-medium text-gray-600">Rating: </span>{fb.rating}/5</div>
                        </div>
                        {fb.response && (
                          <div className="bg-blue-50 rounded-lg p-3 text-sm">
                            <p className="text-xs font-semibold text-blue-600 mb-1">Response by {fb.respondedBy}:</p>
                            <p className="text-gray-700">{fb.response}</p>
                          </div>
                        )}
                        <div className="flex gap-2">
                          <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white text-xs"
                            onClick={() => { setSelected(fb); setNewStatus(fb.status === "New" ? "Reviewed" : "Resolved"); setRespondOpen(true); }}>
                            <MessageSquare className="h-3.5 w-3.5 mr-1.5" />
                            {fb.status === "Resolved" ? "Edit Response" : "Respond"}
                          </Button>
                          {fb.status !== "Resolved" && (
                            <Button size="sm" variant="outline" className="text-xs"
                              onClick={() => respondMutation.mutate()}>
                              Mark Resolved
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Respond Dialog */}
      <Dialog open={respondOpen} onOpenChange={setRespondOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Respond to Feedback</DialogTitle></DialogHeader>
          <div className="space-y-4 pt-2">
            {selected && (
              <div className="bg-gray-50 rounded-lg p-3 text-sm">
                <p className="font-medium text-gray-800">{selected.customerName}</p>
                <StarRow rating={selected.rating} />
                <p className="text-gray-600 mt-1 text-xs italic">"{selected.comment}"</p>
              </div>
            )}
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">Update Status</label>
              <Select value={newStatus} onValueChange={setNewStatus}>
                <SelectTrigger className="bg-white"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Reviewed">Reviewed</SelectItem>
                  <SelectItem value="Resolved">Resolved</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">Responded By</label>
              <Input value={respondedBy} onChange={e => setRespondedBy(e.target.value)} placeholder="e.g. Manager / Ahmed K." />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1 block">Response Message</label>
              <Textarea value={response} onChange={e => setResponse(e.target.value)} placeholder="Type your response to the customer..." rows={3} />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setRespondOpen(false)}>Cancel</Button>
              <Button className="flex-1 bg-blue-600 hover:bg-blue-700" disabled={respondMutation.isPending}
                onClick={() => respondMutation.mutate()}>Save Response</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
