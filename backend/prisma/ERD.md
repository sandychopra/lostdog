```mermaid
erDiagram

  "user" {
    String id "🗝️"
    String name 
    String email 
    Boolean email_verified 
    String image "❓"
    Boolean is_super_admin 
    DateTime deactivated_at "❓"
    Boolean must_change_password 
    DateTime last_login_at "❓"
    DateTime last_active_at "❓"
    DateTime created_at 
    DateTime updated_at 
    }
  

  "session" {
    String id "🗝️"
    DateTime expires_at 
    String token 
    DateTime created_at 
    DateTime updated_at 
    String ip_address "❓"
    String user_agent "❓"
    String user_id 
    }
  

  "account" {
    String id "🗝️"
    String account_id 
    String provider_id 
    String user_id 
    String access_token "❓"
    String refresh_token "❓"
    String id_token "❓"
    DateTime access_token_expires_at "❓"
    DateTime refresh_token_expires_at "❓"
    String scope "❓"
    String password "❓"
    DateTime created_at 
    DateTime updated_at 
    }
  

  "verification" {
    String id "🗝️"
    String identifier 
    String value 
    DateTime expires_at 
    DateTime created_at 
    DateTime updated_at 
    }
  

  "organization" {
    Int id "🗝️"
    String name 
    String slug 
    String partner_rescue_name "❓"
    String logo_key "❓"
    DateTime archived_at "❓"
    DateTime created_at 
    DateTime updated_at 
    }
  

  "location" {
    Int id "🗝️"
    Int organization_id 
    String name 
    String slug 
    String time_zone 
    String notification_emails 
    DateTime archived_at "❓"
    DateTime created_at 
    DateTime updated_at 
    }
  

  "organization_membership" {
    Int id "🗝️"
    String user_id 
    Int organization_id 
    OrganizationRole role 
    DateTime created_at 
    }
  

  "location_membership" {
    Int id "🗝️"
    String user_id 
    Int location_id 
    LocationRole role 
    UserCategory categories 
    DateTime deactivated_at "❓"
    DateTime created_at 
    DateTime updated_at 
    }
  

  "cat_transfer" {
    Int id "🗝️"
    Int cat_id 
    Int from_location_id 
    Int to_location_id 
    String transferred_by_id 
    String note "❓"
    DateTime transferred_at 
    }
  

  "cat" {
    Int id "🗝️"
    Int location_id 
    String name 
    Int age_years "❓"
    Int age_months "❓"
    String sex "❓"
    String color_pattern "❓"
    String collar_color "❓"
    String microchip_number "❓"
    Int kennel_id "❓"
    Int kennel_mates_id "❓"
    CatStatus status 
    DateTime pickup_at "❓"
    String picked_up_by_id "❓"
    DateTime picked_up_at "❓"
    CatStatus picked_up_from_status "❓"
    DewormerStatus dewormer_status 
    DateTime dewormer_due_date "❓"
    Boolean needs_probiotic 
    Int litter_id "❓"
    Boolean active 
    String inactive_reason "❓"
    DateTime created_at 
    DateTime updated_at 
    }
  

  "kennel_mates" {
    Int id "🗝️"
    Int location_id 
    Boolean bonded 
    Int kennel_id "❓"
    DateTime created_at 
    DateTime updated_at 
    }
  

  "litter" {
    Int id "🗝️"
    Int location_id 
    DateTime created_at 
    }
  

  "email_setting" {
    Int location_id 
    String key "🗝️"
    Boolean enabled 
    DateTime updated_at 
    String updated_by_id "❓"
    }
  

  "reminder" {
    Int id "🗝️"
    Int location_id 
    String text 
    Boolean active 
    Int sort_order 
    DateTime created_at 
    DateTime updated_at 
    }
  

  "kennel" {
    Int id "🗝️"
    Int location_id 
    Int number 
    KennelState state 
    DateTime deleted_at "❓"
    }
  

  "shift_report" {
    Int id "🗝️"
    Int location_id 
    String author_id 
    ShiftType shift_type "❓"
    DateTime date 
    Boolean is_split_shift 
    SplitShiftPosition split_shift_position "❓"
    ShiftReportStatus status 
    DateTime submitted_at "❓"
    String cleaning_notes "❓"
    String supplies_notes "❓"
    String other_notes "❓"
    DateTime email_sent_at "❓"
    Int email_attempts 
    String email_last_error "❓"
    Boolean email_skipped 
    Boolean resubmitted 
    DateTime created_at 
    DateTime updated_at 
    }
  

  "shift_report_kennel_status" {
    Int shift_report_id 
    Int kennel_id 
    KennelState reported_state 
    }
  

  "cat_entry" {
    Int id "🗝️"
    Int shift_report_id 
    CatEntryType entry_type 
    Int cat_id "❓"
    Int kennel_mates_id "❓"
    Int fecal_scores 
    Boolean fecal_empty 
    Boolean pee "❓"
    String pee_poop_notes "❓"
    FoodAmount dry_food_amount "❓"
    String food_notes "❓"
    FoodAmount wet_food_amount "❓"
    DateTime created_at 
    DateTime updated_at 
    }
  

  "kennel_mates_entry_cat_detail" {
    Int id "🗝️"
    Int cat_entry_id 
    Int cat_id 
    FoodAmount wet_food_amount "❓"
    String food_notes "❓"
    }
  

  "probiotic_dose" {
    Int id "🗝️"
    Int cat_id 
    String logged_by_id 
    DateTime logged_at 
    }
  

  "photo" {
    Int id "🗝️"
    Int location_id 
    Int shift_report_id "❓"
    String uploaded_by_id 
    String storage_key 
    String thumbnail_key "❓"
    DateTime uploaded_at 
    Int cat_entry_id "❓"
    String client_upload_id "❓"
    }
  

  "pending_storage_delete" {
    Int id "🗝️"
    String key 
    Int attempts 
    String last_error "❓"
    DateTime created_at 
    }
  

  "photo_cat_tag" {
    Int photo_id 
    Int cat_id 
    }
  

  "meet_and_greet" {
    Int id "🗝️"
    Int shift_report_id 
    String note "❓"
    DateTime created_at 
    }
  

  "meet_and_greet_cat" {
    Int meet_and_greet_id 
    Int cat_id 
    }
  

  "play_group" {
    Int id "🗝️"
    Int shift_report_id 
    String note "❓"
    DateTime created_at 
    }
  

  "play_group_cat" {
    Int play_group_id 
    Int cat_id 
    }
  

  "kennel_prep_checklist" {
    Int id "🗝️"
    Int location_id 
    String created_by_id 
    DateTime created_at 
    }
  

  "checklist_action" {
    Int id "🗝️"
    Int checklist_id 
    Int order 
    ChecklistActionType action_type 
    Int kennel_id "❓"
    Int cat_id "❓"
    Int kennel_mates_id "❓"
    String description "❓"
    Boolean completed 
    String completed_by_id "❓"
    DateTime completed_at "❓"
    Int moved_from_kennel_id "❓"
    }
  

  "notification" {
    Int id "🗝️"
    Int location_id 
    NotificationType type 
    Int cat_id "❓"
    Int caused_by_cat_id "❓"
    Int checklist_id "❓"
    Int kennel_id "❓"
    String title "❓"
    String message "❓"
    Boolean resolved 
    DateTime resolved_at "❓"
    String resolved_by_id "❓"
    Boolean dismissed 
    DismissReason dismiss_reason "❓"
    String dismiss_note "❓"
    String created_by_id "❓"
    String comment "❓"
    DateTime commented_at "❓"
    String commented_by_id "❓"
    Boolean email_sent 
    Int email_attempts 
    String email_last_error "❓"
    Boolean email_skipped 
    DateTime created_at 
    }
  

  "sign_task" {
    Int id "🗝️"
    Int location_id 
    Int cat_id 
    Int kennel_id 
    SignAction action 
    Int notification_id 
    TaskState state 
    String completed_by_id "❓"
    DateTime completed_at "❓"
    }
  

  "kennel_move_request" {
    Int id "🗝️"
    Int location_id 
    Int cat_id "❓"
    Int kennel_mates_id "❓"
    Int from_kennel_id 
    Int to_kennel_id 
    String requested_by_id 
    String reason "❓"
    TaskState state 
    String completed_by_id "❓"
    DateTime completed_at "❓"
    Int notification_id "❓"
    DateTime created_at 
    }
  

  "activity_log" {
    Int id "🗝️"
    Int location_id 
    ActivityEntityType entity_type 
    Int entity_id 
    ActivityAction action 
    String actor_id "❓"
    String description 
    DateTime created_at 
    }
  

  "medical_note" {
    Int id "🗝️"
    Int shift_report_id 
    Int cat_id 
    String note 
    Boolean urgent 
    Int concern_notification_id "❓"
    DateTime created_at 
    }
  

  "feedback" {
    Int id "🗝️"
    Int location_id "❓"
    FeedbackType type 
    String title 
    String description 
    FeedbackStatus status 
    FeedbackPriority priority "❓"
    String internal_notes "❓"
    String page_url "❓"
    String user_agent "❓"
    String submitted_by_id 
    DateTime status_changed_at "❓"
    DateTime created_at 
    DateTime updated_at 
    }
  

  "feedback_comment" {
    Int id "🗝️"
    Int feedback_id 
    String author_id 
    String body 
    DateTime created_at 
    }
  

  "feedback_attachment" {
    Int id "🗝️"
    Int feedback_id 
    String uploaded_by_id 
    String storage_key 
    String thumbnail_key "❓"
    DateTime created_at 
    }
  
    "session" }o--|| "user" : "user"
    "account" }o--|| "user" : "user"
    "location" }o--|| "organization" : "organization"
    "organization_membership" }o--|| "user" : "user"
    "organization_membership" }o--|| "organization" : "organization"
    "location_membership" }o--|| "user" : "user"
    "location_membership" }o--|| "location" : "location"
    "cat_transfer" }o--|| "cat" : "cat"
    "cat_transfer" }o--|| "location" : "fromLocation"
    "cat_transfer" }o--|| "location" : "toLocation"
    "cat_transfer" }o--|| "user" : "transferredBy"
    "cat" }o--|| "location" : "location"
    "cat" }o--|o "kennel" : "kennel"
    "cat" }o--|o "kennel_mates" : "kennelMates"
    "cat" }o--|o "user" : "pickedUpBy"
    "cat" }o--|o "litter" : "litter"
    "kennel_mates" }o--|| "location" : "location"
    "kennel_mates" }o--|o "kennel" : "kennel"
    "litter" }o--|| "location" : "location"
    "email_setting" }o--|| "location" : "location"
    "email_setting" }o--|o "user" : "updatedBy"
    "reminder" }o--|| "location" : "location"
    "kennel" }o--|| "location" : "location"
    "shift_report" }o--|| "location" : "location"
    "shift_report" }o--|| "user" : "author"
    "shift_report_kennel_status" }o--|| "shift_report" : "shiftReport"
    "shift_report_kennel_status" }o--|| "kennel" : "kennel"
    "cat_entry" }o--|| "shift_report" : "shiftReport"
    "cat_entry" }o--|o "cat" : "cat"
    "cat_entry" }o--|o "kennel_mates" : "kennelMates"
    "kennel_mates_entry_cat_detail" }o--|| "cat_entry" : "catEntry"
    "kennel_mates_entry_cat_detail" }o--|| "cat" : "cat"
    "probiotic_dose" }o--|| "cat" : "cat"
    "probiotic_dose" }o--|| "user" : "loggedBy"
    "photo" }o--|| "location" : "location"
    "photo" }o--|o "shift_report" : "shiftReport"
    "photo" }o--|| "user" : "uploadedBy"
    "photo" }o--|o "cat_entry" : "catEntry"
    "photo_cat_tag" }o--|| "photo" : "photo"
    "photo_cat_tag" }o--|| "cat" : "cat"
    "meet_and_greet" }o--|| "shift_report" : "shiftReport"
    "meet_and_greet_cat" }o--|| "meet_and_greet" : "meetAndGreet"
    "meet_and_greet_cat" }o--|| "cat" : "cat"
    "play_group" }o--|| "shift_report" : "shiftReport"
    "play_group_cat" }o--|| "play_group" : "playGroup"
    "play_group_cat" }o--|| "cat" : "cat"
    "kennel_prep_checklist" }o--|| "location" : "location"
    "kennel_prep_checklist" }o--|| "user" : "createdBy"
    "checklist_action" }o--|| "kennel_prep_checklist" : "checklist"
    "checklist_action" }o--|o "kennel" : "kennel"
    "checklist_action" }o--|o "cat" : "cat"
    "checklist_action" }o--|o "kennel_mates" : "kennelMates"
    "checklist_action" }o--|o "user" : "completedBy"
    "notification" }o--|| "location" : "location"
    "notification" }o--|o "cat" : "cat"
    "notification" }o--|o "cat" : "causedByCat"
    "notification" }o--|o "kennel_prep_checklist" : "checklist"
    "notification" }o--|o "kennel" : "kennel"
    "notification" }o--|o "user" : "resolvedBy"
    "notification" }o--|o "user" : "createdBy"
    "notification" }o--|o "user" : "commentedBy"
    "sign_task" }o--|| "location" : "location"
    "sign_task" }o--|| "cat" : "cat"
    "sign_task" }o--|| "kennel" : "kennel"
    "sign_task" }o--|| "notification" : "notification"
    "sign_task" }o--|o "user" : "completedBy"
    "kennel_move_request" }o--|| "location" : "location"
    "kennel_move_request" }o--|o "cat" : "cat"
    "kennel_move_request" }o--|o "kennel_mates" : "kennelMates"
    "kennel_move_request" }o--|| "kennel" : "fromKennel"
    "kennel_move_request" }o--|| "kennel" : "toKennel"
    "kennel_move_request" }o--|| "user" : "requestedBy"
    "kennel_move_request" }o--|o "user" : "completedBy"
    "kennel_move_request" }o--|o "notification" : "notification"
    "activity_log" }o--|| "location" : "location"
    "activity_log" }o--|o "user" : "actor"
    "medical_note" }o--|| "shift_report" : "shiftReport"
    "medical_note" }o--|| "cat" : "cat"
    "medical_note" }o--|o "notification" : "concernNotification"
    "feedback" }o--|o "location" : "location"
    "feedback" }o--|| "user" : "submittedBy"
    "feedback_comment" }o--|| "feedback" : "feedback"
    "feedback_comment" }o--|| "user" : "author"
    "feedback_attachment" }o--|| "feedback" : "feedback"
    "feedback_attachment" }o--|| "user" : "uploadedBy"
```
