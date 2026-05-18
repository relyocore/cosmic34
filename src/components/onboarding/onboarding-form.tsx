"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const schema = z.object({
  full_name: z.string().min(2, "Please share your full name"),
  date_of_birth: z.string().min(1, "Date of birth is required"),
  time_of_birth: z.string().optional(),
  place_of_birth: z.string().min(2, "City / village name is required"),
  gender: z.enum(["male", "female", "other", ""]).optional(),
});

type FormValues = z.infer<typeof schema>;

type Props = {
  next: string;
  defaultValues: {
    full_name: string;
    date_of_birth: string;
    time_of_birth: string;
    place_of_birth: string;
    gender: string;
  };
};

export function OnboardingForm({ next, defaultValues }: Props) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      full_name: defaultValues.full_name,
      date_of_birth: defaultValues.date_of_birth,
      time_of_birth: defaultValues.time_of_birth,
      place_of_birth: defaultValues.place_of_birth,
      gender: (defaultValues.gender as FormValues["gender"]) ?? "",
    },
  });

  const gender = watch("gender");

  async function onSubmit(values: FormValues) {
    setSubmitting(true);
    const res = await fetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...values,
        gender: values.gender || null,
        time_of_birth: values.time_of_birth || null,
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      toast.error(body.error ?? "Could not save your details");
      setSubmitting(false);
      return;
    }
    toast.success("Pranam. Your kundli details are saved.");
    router.replace(next);
    router.refresh();
  }

  return (
    <Card className="w-full max-w-xl border-border/70 bg-card/80 backdrop-blur shadow-xl shadow-amber-900/5">
      <CardHeader className="space-y-2">
        <div className="flex items-center gap-2 text-sm text-primary">
          <Sparkles className="size-4" />
          <span className="font-medium tracking-wide">Birth details</span>
        </div>
        <CardTitle className="font-heading text-3xl tracking-tight">
          A correct kundli starts with correct details
        </CardTitle>
        <CardDescription>
          Vaidik uses these to study your lagna, rashi, nakshatra and current
          dasha. The more accurate your time of birth, the deeper the reading.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="full_name">Full name</Label>
            <Input
              id="full_name"
              placeholder="As written on official records"
              {...register("full_name")}
              aria-invalid={!!errors.full_name}
            />
            {errors.full_name ? (
              <p className="text-xs text-destructive">
                {errors.full_name.message}
              </p>
            ) : null}
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="date_of_birth">Date of birth</Label>
              <Input
                id="date_of_birth"
                type="date"
                {...register("date_of_birth")}
                aria-invalid={!!errors.date_of_birth}
              />
              {errors.date_of_birth ? (
                <p className="text-xs text-destructive">
                  {errors.date_of_birth.message}
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="time_of_birth">
                Time of birth{" "}
                <span className="text-muted-foreground font-normal">
                  (optional)
                </span>
              </Label>
              <Input
                id="time_of_birth"
                type="time"
                {...register("time_of_birth")}
              />
              <p className="text-xs text-muted-foreground">
                If unknown, we will use a Surya kundli (sun-based reading).
              </p>
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="place_of_birth">Place of birth</Label>
              <Input
                id="place_of_birth"
                placeholder="City, State, Country"
                {...register("place_of_birth")}
                aria-invalid={!!errors.place_of_birth}
              />
              {errors.place_of_birth ? (
                <p className="text-xs text-destructive">
                  {errors.place_of_birth.message}
                </p>
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="gender">
              Gender{" "}
              <span className="text-muted-foreground font-normal">
                (optional)
              </span>
            </Label>
            <Select
              value={gender || undefined}
              onValueChange={(v) =>
                setValue("gender", v as FormValues["gender"], {
                  shouldValidate: true,
                })
              }
            >
              <SelectTrigger id="gender" className="w-full">
                <SelectValue placeholder="Prefer not to say" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="male">Male</SelectItem>
                <SelectItem value="female">Female</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Button
            type="submit"
            size="lg"
            disabled={submitting}
            className="w-full h-11 mt-2"
          >
            {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
            Continue to consultation
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
