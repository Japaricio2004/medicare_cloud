import { randomUUID } from "node:crypto";
import {
  ChimeSDKMeetingsClient,
  CreateMeetingCommand,
  CreateAttendeeCommand,
  DeleteMeetingCommand
} from "@aws-sdk/client-chime-sdk-meetings";

export function chimeEnabled() {
  return process.env.VIDEO_PROVIDER === "chime";
}

function getClient() {
  return new ChimeSDKMeetingsClient({ region: process.env.CHIME_CONTROL_REGION || "us-east-1" });
}

export async function createChimeMeeting(appointmentId) {
  const mediaRegion = process.env.CHIME_MEDIA_REGION;
  if (!mediaRegion) throw new Error("Configura CHIME_MEDIA_REGION para iniciar videoconsultas con Amazon Chime.");
  const response = await getClient().send(new CreateMeetingCommand({
    ClientRequestToken: randomUUID(),
    ExternalMeetingId: `medicare-appointment-${appointmentId}-${randomUUID()}`.slice(0, 64),
    MediaRegion: mediaRegion
  }));
  if (!response.Meeting?.MeetingId) throw new Error("Amazon Chime no devolvió una sala válida.");
  return response.Meeting;
}

export async function createChimeAttendee(meetingId, userId) {
  const response = await getClient().send(new CreateAttendeeCommand({
    MeetingId: meetingId,
    ExternalUserId: `medicare-user-${userId}`.slice(0, 64),
    Capabilities: { Audio: "SendReceive", Video: "SendReceive", Content: "None" }
  }));
  if (!response.Attendee?.AttendeeId || !response.Attendee?.JoinToken) {
    throw new Error("Amazon Chime no devolvió los datos de acceso a la sala.");
  }
  return response.Attendee;
}

export async function deleteChimeMeeting(meetingId) {
  if (meetingId) await getClient().send(new DeleteMeetingCommand({ MeetingId: meetingId }));
}
